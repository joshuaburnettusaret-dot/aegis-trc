-- Migration: Create Dead Letter Queue (DLQ) table for failed connector data
-- Created: 2024-11-05

BEGIN;

-- Create DLQ table for failed connector events
CREATE TABLE IF NOT EXISTS connector_dlq (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    connector_type VARCHAR(50) NOT NULL, -- 'servicenow', 'splunk', 'tenable', etc.
    connector_id UUID,
    original_event_id VARCHAR(255),
    event_data JSONB NOT NULL,
    error_message TEXT NOT NULL,
    error_code VARCHAR(50),
    stack_trace TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 3,
    last_attempt_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    next_retry_at TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retrying', 'failed', 'purged', 'replayed')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    metadata JSONB DEFAULT '{}'
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_connector_dlq_tenant_id ON connector_dlq(tenant_id);
CREATE INDEX IF NOT EXISTS idx_connector_dlq_connector_type ON connector_dlq(connector_type);
CREATE INDEX IF NOT EXISTS idx_connector_dlq_status ON connector_dlq(status);
CREATE INDEX IF NOT EXISTS idx_connector_dlq_next_retry_at ON connector_dlq(next_retry_at);
CREATE INDEX IF NOT EXISTS idx_connector_dlq_created_at ON connector_dlq(created_at);
CREATE INDEX IF NOT EXISTS idx_connector_dlq_retry_count ON connector_dlq(retry_count);

-- Add trigger for updated_at
CREATE TRIGGER update_connector_dlq_updated_at 
    BEFORE UPDATE ON connector_dlq 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();

-- Create function to calculate next retry time with exponential backoff
CREATE OR REPLACE FUNCTION calculate_next_retry_time(retry_count INTEGER)
RETURNS TIMESTAMP WITH TIME ZONE AS $$
BEGIN
    -- Exponential backoff: 2^retry_count minutes, max 24 hours
    RETURN NOW() + INTERVAL '1 minute' * LEAST(POWER(2, retry_count), 1440);
END;
$$ LANGUAGE plpgsql;

-- Create function to add items to DLQ
CREATE OR REPLACE FUNCTION add_to_dlq(
    p_tenant_id UUID,
    p_connector_type VARCHAR(50),
    p_connector_id UUID,
    p_original_event_id VARCHAR(255),
    p_event_data JSONB,
    p_error_message TEXT,
    p_error_code VARCHAR(50) DEFAULT NULL,
    p_stack_trace TEXT DEFAULT NULL,
    p_max_retries INTEGER DEFAULT 3
)
RETURNS UUID AS $$
DECLARE
    dlq_id UUID;
BEGIN
    INSERT INTO connector_dlq (
        tenant_id,
        connector_type,
        connector_id,
        original_event_id,
        event_data,
        error_message,
        error_code,
        stack_trace,
        max_retries,
        next_retry_at
    ) VALUES (
        p_tenant_id,
        p_connector_type,
        p_connector_id,
        p_original_event_id,
        p_event_data,
        p_error_message,
        p_error_code,
        p_stack_trace,
        p_max_retries,
        calculate_next_retry_time(0)
    )
    RETURNING id INTO dlq_id;
    
    RETURN dlq_id;
END;
$$ LANGUAGE plpgsql;

-- Create function to increment retry count and update next retry time
CREATE OR REPLACE FUNCTION increment_retry_count(p_dlq_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    current_retry_count INTEGER;
    max_retry_count INTEGER;
BEGIN
    UPDATE connector_dlq 
    SET 
        retry_count = retry_count + 1,
        last_attempt_at = NOW(),
        next_retry_at = calculate_next_retry_time(retry_count + 1),
        status = CASE 
            WHEN retry_count + 1 >= max_retries THEN 'failed'
            ELSE 'pending'
        END
    WHERE id = p_dlq_id
    RETURNING retry_count, max_retries INTO current_retry_count, max_retry_count;
    
    RETURN current_retry_count < max_retry_count;
END;
$$ LANGUAGE plpgsql;

COMMIT;