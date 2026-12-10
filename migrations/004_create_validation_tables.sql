-- Create webhook events table for audit trail
CREATE TABLE IF NOT EXISTS webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source VARCHAR(100) NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    source_ip INET,
    user_agent TEXT,
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Add indexes for webhook events
CREATE INDEX IF NOT EXISTS webhook_events_source_idx ON webhook_events(source);
CREATE INDEX IF NOT EXISTS webhook_events_event_type_idx ON webhook_events(event_type);
CREATE INDEX IF NOT EXISTS webhook_events_processed_at_idx ON webhook_events(processed_at);
CREATE INDEX IF NOT EXISTS webhook_events_tenant_id_idx ON webhook_events(tenant_id);
CREATE INDEX IF NOT EXISTS webhook_events_source_ip_idx ON webhook_events(source_ip);

-- Enable RLS on webhook_events
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY webhook_events_tenant_isolation ON webhook_events
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID OR tenant_id IS NULL);

-- Add external_id and source columns to incidents table for webhook integration
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS external_id VARCHAR(255);
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS external_number VARCHAR(100);
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS source VARCHAR(100) DEFAULT 'manual';
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS source_created_at TIMESTAMP;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS source_updated_at TIMESTAMP;

-- Add indexes for external references
CREATE INDEX IF NOT EXISTS incidents_external_id_idx ON incidents(external_id, source);
CREATE INDEX IF NOT EXISTS incidents_source_idx ON incidents(source);
CREATE UNIQUE INDEX IF NOT EXISTS incidents_external_unique_idx ON incidents(external_id, source) WHERE external_id IS NOT NULL;

-- Create validation_errors table for tracking validation failures
CREATE TABLE IF NOT EXISTS validation_errors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    endpoint VARCHAR(255) NOT NULL,
    method VARCHAR(10) NOT NULL,
    source_ip INET NOT NULL,
    user_agent TEXT,
    payload_hash VARCHAR(64) NOT NULL, -- SHA-256 hash of payload
    error_count INTEGER NOT NULL DEFAULT 1,
    errors JSONB NOT NULL,
    first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE
);

-- Add indexes for validation errors
CREATE INDEX IF NOT EXISTS validation_errors_endpoint_idx ON validation_errors(endpoint);
CREATE INDEX IF NOT EXISTS validation_errors_source_ip_idx ON validation_errors(source_ip);
CREATE INDEX IF NOT EXISTS validation_errors_payload_hash_idx ON validation_errors(payload_hash);
CREATE INDEX IF NOT EXISTS validation_errors_first_seen_idx ON validation_errors(first_seen);
CREATE INDEX IF NOT EXISTS validation_errors_tenant_id_idx ON validation_errors(tenant_id);

-- Enable RLS on validation_errors
ALTER TABLE validation_errors ENABLE ROW LEVEL SECURITY;

CREATE POLICY validation_errors_tenant_isolation ON validation_errors
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID OR tenant_id IS NULL);

-- Create rate_limit_violations table for tracking rate limit violations
CREATE TABLE IF NOT EXISTS rate_limit_violations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_ip INET NOT NULL,
    endpoint VARCHAR(255) NOT NULL,
    violation_type VARCHAR(100) NOT NULL,
    violation_count INTEGER NOT NULL DEFAULT 1,
    window_start TIMESTAMP NOT NULL,
    window_end TIMESTAMP NOT NULL,
    blocked_until TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE
);

-- Add indexes for rate limit violations
CREATE INDEX IF NOT EXISTS rate_limit_violations_source_ip_idx ON rate_limit_violations(source_ip);
CREATE INDEX IF NOT EXISTS rate_limit_violations_endpoint_idx ON rate_limit_violations(endpoint);
CREATE INDEX IF NOT EXISTS rate_limit_violations_window_idx ON rate_limit_violations(window_start, window_end);
CREATE INDEX IF NOT EXISTS rate_limit_violations_blocked_until_idx ON rate_limit_violations(blocked_until);

-- Enable RLS on rate_limit_violations
ALTER TABLE rate_limit_violations ENABLE ROW LEVEL SECURITY;

CREATE POLICY rate_limit_violations_tenant_isolation ON rate_limit_violations
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID OR tenant_id IS NULL);

-- Function to clean up old validation errors and rate limit violations
CREATE OR REPLACE FUNCTION cleanup_validation_data()
RETURNS INTEGER AS $$
DECLARE
    deleted_count INTEGER := 0;
BEGIN
    -- Delete validation errors older than 30 days
    DELETE FROM validation_errors 
    WHERE first_seen < NOW() - INTERVAL '30 days';
    
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    
    -- Delete rate limit violations older than 7 days
    DELETE FROM rate_limit_violations 
    WHERE created_at < NOW() - INTERVAL '7 days';
    
    -- Delete webhook events older than 90 days
    DELETE FROM webhook_events 
    WHERE processed_at < NOW() - INTERVAL '90 days';
    
    RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- Function to record validation error
CREATE OR REPLACE FUNCTION record_validation_error(
    p_endpoint VARCHAR(255),
    p_method VARCHAR(10),
    p_source_ip INET,
    p_user_agent TEXT,
    p_payload_hash VARCHAR(64),
    p_errors JSONB,
    p_tenant_id UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    error_id UUID;
BEGIN
    -- Try to update existing record
    UPDATE validation_errors 
    SET error_count = error_count + 1,
        last_seen = CURRENT_TIMESTAMP,
        errors = p_errors
    WHERE endpoint = p_endpoint 
      AND source_ip = p_source_ip 
      AND payload_hash = p_payload_hash
      AND (tenant_id = p_tenant_id OR (tenant_id IS NULL AND p_tenant_id IS NULL))
    RETURNING id INTO error_id;
    
    -- If no existing record, insert new one
    IF error_id IS NULL THEN
        INSERT INTO validation_errors (
            endpoint, method, source_ip, user_agent, 
            payload_hash, errors, tenant_id
        ) VALUES (
            p_endpoint, p_method, p_source_ip, p_user_agent,
            p_payload_hash, p_errors, p_tenant_id
        ) RETURNING id INTO error_id;
    END IF;
    
    RETURN error_id;
END;
$$ LANGUAGE plpgsql;

-- Function to record rate limit violation
CREATE OR REPLACE FUNCTION record_rate_limit_violation(
    p_source_ip INET,
    p_endpoint VARCHAR(255),
    p_violation_type VARCHAR(100),
    p_window_minutes INTEGER DEFAULT 60,
    p_block_minutes INTEGER DEFAULT NULL,
    p_tenant_id UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    violation_id UUID;
    window_start TIMESTAMP;
    window_end TIMESTAMP;
    blocked_until TIMESTAMP;
BEGIN
    window_start := date_trunc('hour', CURRENT_TIMESTAMP) + 
                   (EXTRACT(minute FROM CURRENT_TIMESTAMP)::INTEGER / p_window_minutes) * 
                   (p_window_minutes || ' minutes')::INTERVAL;
    window_end := window_start + (p_window_minutes || ' minutes')::INTERVAL;
    
    IF p_block_minutes IS NOT NULL THEN
        blocked_until := CURRENT_TIMESTAMP + (p_block_minutes || ' minutes')::INTERVAL;
    END IF;
    
    -- Try to update existing violation in the same window
    UPDATE rate_limit_violations 
    SET violation_count = violation_count + 1,
        blocked_until = COALESCE(blocked_until, rate_limit_violations.blocked_until)
    WHERE source_ip = p_source_ip 
      AND endpoint = p_endpoint 
      AND violation_type = p_violation_type
      AND window_start = window_start
      AND (tenant_id = p_tenant_id OR (tenant_id IS NULL AND p_tenant_id IS NULL))
    RETURNING id INTO violation_id;
    
    -- If no existing violation in this window, insert new one
    IF violation_id IS NULL THEN
        INSERT INTO rate_limit_violations (
            source_ip, endpoint, violation_type, window_start, 
            window_end, blocked_until, tenant_id
        ) VALUES (
            p_source_ip, p_endpoint, p_violation_type, window_start,
            window_end, blocked_until, p_tenant_id
        ) RETURNING id INTO violation_id;
    END IF;
    
    RETURN violation_id;
END;
$$ LANGUAGE plpgsql;

-- Create scheduled job to cleanup validation data (if pg_cron is available)
-- SELECT cron.schedule('cleanup-validation-data', '0 2 * * *', 'SELECT cleanup_validation_data();');