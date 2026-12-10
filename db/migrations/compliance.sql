-- Aegis Cyber Compliance Management Schema
-- Migration: Create compliance control catalogs, status tracking, and evidence workflow

BEGIN;

-- Compliance frameworks and control catalogs
CREATE TABLE IF NOT EXISTS compliance_frameworks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL UNIQUE, -- SOC2, ISO27001, NIST, etc.
    version VARCHAR(50) NOT NULL,
    description TEXT,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Control catalog (seeded with SOC2 and ISO27001)
CREATE TABLE IF NOT EXISTS compliance_controls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id UUID NOT NULL REFERENCES compliance_frameworks(id),
    control_id VARCHAR(50) NOT NULL, -- CC1.1, A.5.1.1, etc.
    family VARCHAR(100) NOT NULL, -- Control Environment, Access Control, etc.
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    control_type VARCHAR(50) NOT NULL, -- preventive, detective, corrective
    maturity_level VARCHAR(50), -- basic, intermediate, advanced
    telemetry_rules JSONB, -- Optional automated signal mapping
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(framework_id, control_id)
);

-- Tenant control status tracking
CREATE TABLE IF NOT EXISTS control_status (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    control_id UUID NOT NULL REFERENCES compliance_controls(id),
    status VARCHAR(50) NOT NULL, -- compliant, partial, non_compliant, not_applicable, pending
    owner_id UUID, -- User responsible for this control
    owner_name VARCHAR(255),
    due_date DATE,
    last_evaluated_at TIMESTAMP WITH TIME ZONE,
    evaluation_notes TEXT,
    evidence_count INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by UUID NOT NULL,
    UNIQUE(tenant_id, control_id)
);

-- Evidence storage and workflow
CREATE TABLE IF NOT EXISTS compliance_evidence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    control_id UUID NOT NULL REFERENCES compliance_controls(id),
    evidence_type VARCHAR(100) NOT NULL, -- document, screenshot, log_export, policy, procedure
    file_name VARCHAR(500) NOT NULL,
    file_url TEXT NOT NULL, -- Encrypted file path/URL
    file_hash VARCHAR(64) NOT NULL, -- SHA-256 hash for integrity
    file_size_bytes BIGINT NOT NULL,
    mime_type VARCHAR(100),
    encryption_key_version INTEGER NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    uploaded_by UUID NOT NULL,
    uploaded_by_name VARCHAR(255) NOT NULL,
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    notes TEXT,
    tags JSONB DEFAULT '[]',
    virus_scan_status VARCHAR(50) DEFAULT 'pending', -- pending, clean, infected, error
    virus_scan_result JSONB,
    retention_until TIMESTAMP WITH TIME ZONE,
    INDEX(tenant_id, control_id, version)
);

-- Evidence versions for change tracking
CREATE TABLE IF NOT EXISTS evidence_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    evidence_id UUID NOT NULL REFERENCES compliance_evidence(id),
    version INTEGER NOT NULL,
    file_url TEXT NOT NULL,
    file_hash VARCHAR(64) NOT NULL,
    uploaded_by UUID NOT NULL,
    uploaded_by_name VARCHAR(255) NOT NULL,
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    change_notes TEXT,
    UNIQUE(evidence_id, version)
);

-- Compliance assessments and reports
CREATE TABLE IF NOT EXISTS compliance_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    framework_id UUID NOT NULL REFERENCES compliance_frameworks(id),
    assessment_name VARCHAR(255) NOT NULL,
    assessment_type VARCHAR(100) NOT NULL, -- self_assessment, external_audit, continuous
    status VARCHAR(50) NOT NULL, -- draft, in_progress, completed, certified
    assessor_name VARCHAR(255),
    assessor_organization VARCHAR(255),
    start_date DATE NOT NULL,
    end_date DATE,
    certification_date DATE,
    expires_at DATE,
    created_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Assessment control results
CREATE TABLE IF NOT EXISTS assessment_control_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id UUID NOT NULL REFERENCES compliance_assessments(id),
    control_id UUID NOT NULL REFERENCES compliance_controls(id),
    result VARCHAR(50) NOT NULL, -- pass, fail, not_applicable, not_tested
    score INTEGER, -- 0-100 if applicable
    findings TEXT,
    recommendations TEXT,
    evidence_references JSONB DEFAULT '[]', -- Array of evidence IDs
    tested_by VARCHAR(255),
    tested_at TIMESTAMP WITH TIME ZONE,
    UNIQUE(assessment_id, control_id)
);

-- Compliance export logs
CREATE TABLE IF NOT EXISTS compliance_exports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    framework_id UUID NOT NULL REFERENCES compliance_frameworks(id),
    export_type VARCHAR(100) NOT NULL, -- full_report, evidence_pack, status_summary
    file_path TEXT NOT NULL,
    file_hash VARCHAR(64) NOT NULL,
    controls_included INTEGER NOT NULL,
    evidence_items_included INTEGER NOT NULL,
    generated_by UUID NOT NULL,
    generated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE DEFAULT (NOW() + INTERVAL '30 days')
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_compliance_controls_framework ON compliance_controls(framework_id);
CREATE INDEX IF NOT EXISTS idx_compliance_controls_family ON compliance_controls(family);

CREATE INDEX IF NOT EXISTS idx_control_status_tenant ON control_status(tenant_id);
CREATE INDEX IF NOT EXISTS idx_control_status_control ON control_status(control_id);
CREATE INDEX IF NOT EXISTS idx_control_status_status ON control_status(status);
CREATE INDEX IF NOT EXISTS idx_control_status_owner ON control_status(owner_id);
CREATE INDEX IF NOT EXISTS idx_control_status_due_date ON control_status(due_date);

CREATE INDEX IF NOT EXISTS idx_compliance_evidence_tenant ON compliance_evidence(tenant_id);
CREATE INDEX IF NOT EXISTS idx_compliance_evidence_control ON compliance_evidence(control_id);
CREATE INDEX IF NOT EXISTS idx_compliance_evidence_type ON compliance_evidence(evidence_type);
CREATE INDEX IF NOT EXISTS idx_compliance_evidence_uploaded_at ON compliance_evidence(uploaded_at);

CREATE INDEX IF NOT EXISTS idx_evidence_versions_evidence ON evidence_versions(evidence_id);

CREATE INDEX IF NOT EXISTS idx_compliance_assessments_tenant ON compliance_assessments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_compliance_assessments_framework ON compliance_assessments(framework_id);
CREATE INDEX IF NOT EXISTS idx_compliance_assessments_status ON compliance_assessments(status);

CREATE INDEX IF NOT EXISTS idx_assessment_results_assessment ON assessment_control_results(assessment_id);
CREATE INDEX IF NOT EXISTS idx_assessment_results_control ON assessment_control_results(control_id);

CREATE INDEX IF NOT EXISTS idx_compliance_exports_tenant ON compliance_exports(tenant_id);
CREATE INDEX IF NOT EXISTS idx_compliance_exports_generated_at ON compliance_exports(generated_at);

-- Insert compliance frameworks
INSERT INTO compliance_frameworks (name, version, description) VALUES
(
    'SOC2',
    '2017',
    'Service Organization Control 2 - Trust Services Criteria for Security, Availability, Processing Integrity, Confidentiality, and Privacy'
),
(
    'ISO27001',
    '2022',
    'ISO/IEC 27001:2022 - Information Security Management Systems Requirements'
),
(
    'NIST_CSF',
    '1.1',
    'NIST Cybersecurity Framework v1.1 - Identify, Protect, Detect, Respond, Recover'
) ON CONFLICT (name) DO NOTHING;

-- Insert SOC2 control catalog
INSERT INTO compliance_controls (framework_id, control_id, family, title, description, control_type, maturity_level, telemetry_rules) VALUES
-- Common Criteria (CC) - Control Environment
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC1.1',
    'Control Environment',
    'Demonstrates Commitment to Integrity and Ethical Values',
    'The entity demonstrates a commitment to integrity and ethical values through policies, procedures, and actions.',
    'preventive',
    'basic',
    '{"signals": ["policy_reviews", "ethics_training"], "frequency": "annual"}'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC1.2',
    'Control Environment',
    'Exercises Oversight Responsibility',
    'The board of directors demonstrates independence from management and exercises oversight of the development and performance of internal control.',
    'detective',
    'intermediate',
    '{"signals": ["board_meetings", "audit_committee_reviews"], "frequency": "quarterly"}'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC2.1',
    'Communication and Information',
    'Communicates Internal Control Information',
    'The entity obtains or generates and uses relevant, quality information to support the functioning of internal control.',
    'preventive',
    'basic',
    '{"signals": ["policy_distribution", "training_completion"], "frequency": "ongoing"}'
),
-- Security Criteria
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC6.1',
    'Logical and Physical Access Controls',
    'Implements Logical Access Security Software',
    'The entity implements logical access security software, infrastructure, and architectures over protected information assets.',
    'preventive',
    'intermediate',
    '{"signals": ["access_control_logs", "authentication_events"], "frequency": "continuous"}'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC6.2',
    'Logical and Physical Access Controls',
    'Restricts Logical Access',
    'Prior to issuing system credentials and granting system access, the entity registers and authorizes new internal and external users.',
    'preventive',
    'basic',
    '{"signals": ["user_provisioning", "access_requests"], "frequency": "continuous"}'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC6.3',
    'Logical and Physical Access Controls',
    'Manages Credentials for Infrastructure and Software',
    'The entity generates and maintains credentials for infrastructure and software to support the effective operation of security controls.',
    'preventive',
    'intermediate',
    '{"signals": ["credential_rotation", "password_policy_compliance"], "frequency": "continuous"}'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC7.1',
    'System Operations',
    'Ensures Authorized System Changes',
    'To meet its objectives, the entity uses detection and monitoring procedures to identify unauthorized changes to software and data.',
    'detective',
    'intermediate',
    '{"signals": ["change_management_logs", "unauthorized_changes"], "frequency": "continuous"}'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'SOC2'),
    'CC8.1',
    'Change Management',
    'Authorizes System Changes',
    'The entity authorizes, designs, develops or acquires, configures, documents, tests, approves, and implements changes to infrastructure, data, software, and procedures.',
    'preventive',
    'advanced',
    '{"signals": ["change_requests", "approval_workflows"], "frequency": "continuous"}'
);

-- Insert ISO27001 control catalog (Annex A controls)
INSERT INTO compliance_controls (framework_id, control_id, family, title, description, control_type, maturity_level) VALUES
-- A.5 Information Security Policies
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.5.1.1',
    'Information Security Policies',
    'Information Security Policy',
    'An information security policy shall be defined, approved by management, published and communicated to employees and relevant external parties.',
    'preventive',
    'basic'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.5.1.2',
    'Information Security Policies',
    'Review of Information Security Policy',
    'The information security policy shall be reviewed at planned intervals or if significant changes occur to ensure its continuing suitability, adequacy and effectiveness.',
    'detective',
    'basic'
),
-- A.6 Organization of Information Security
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.6.1.1',
    'Organization of Information Security',
    'Information Security Roles and Responsibilities',
    'All information security responsibilities shall be defined and allocated.',
    'preventive',
    'basic'
),
-- A.8 Asset Management
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.8.1.1',
    'Asset Management',
    'Inventory of Assets',
    'Assets associated with information and information processing facilities shall be identified and an inventory of these assets shall be drawn up and maintained.',
    'preventive',
    'intermediate'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.8.1.2',
    'Asset Management',
    'Ownership of Assets',
    'Assets maintained in the inventory shall be owned.',
    'preventive',
    'basic'
),
-- A.9 Access Control
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.9.1.1',
    'Access Control',
    'Access Control Policy',
    'An access control policy shall be established, documented and reviewed based on business and information security requirements.',
    'preventive',
    'basic'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.9.2.1',
    'Access Control',
    'User Registration and De-registration',
    'A formal user registration and de-registration process shall be implemented to enable assignment of access rights.',
    'preventive',
    'intermediate'
),
-- A.12 Operations Security
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.12.1.1',
    'Operations Security',
    'Documented Operating Procedures',
    'Operating procedures shall be documented and made available to all users who need them.',
    'preventive',
    'basic'
),
(
    (SELECT id FROM compliance_frameworks WHERE name = 'ISO27001'),
    'A.12.6.1',
    'Operations Security',
    'Management of Technical Vulnerabilities',
    'Information about technical vulnerabilities of information systems being used shall be obtained in a timely fashion.',
    'detective',
    'intermediate'
);

COMMIT;