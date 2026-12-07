export type SeedTemplateSectionKey =
  | 'modules'
  | 'categories'
  | 'request_types'
  | 'taxonomies'
  | 'groups'
  | 'departments';

export interface TemplateRequestTypeSpec {
  name: string;
  codePrefix: string;
  description: string;
  workflowType?: 'standard' | 'finance' | 'hr';
  handlerRoleLabel?: string;
}

export interface TemplateCategorySpec {
  name: string;
  code: string;
  description: string;
  requestTypes: TemplateRequestTypeSpec[];
}

export interface TemplateModuleSpec {
  name: string;
  code: string;
  description: string;
  categories: TemplateCategorySpec[];
}

export interface TemplateTaxonomySpec {
  key: string;
  name: string;
  description: string;
  module: string;
  renderType?: 'select' | 'multi_select' | 'tags';
  terms: Array<{ value: string; label: string }>;
}

export interface TemplateGroupSpec {
  name: string;
  type: string;
  description: string;
}

export interface TemplateDepartmentSpec {
  name: string;
  code: string;
  description: string;
}

export interface OrganizationSeedTemplate {
  key: string;
  name: string;
  industry: string;
  tagline: string;
  description: string;
  accentColor: string;
  modules: TemplateModuleSpec[];
  taxonomies: TemplateTaxonomySpec[];
  groups: TemplateGroupSpec[];
  departments: TemplateDepartmentSpec[];
}

export const ORGANIZATION_SEED_TEMPLATES: OrganizationSeedTemplate[] = [
  {
    key: 'ngo',
    name: 'NGO & Nonprofit',
    industry: 'Nonprofit & Social Impact',
    tagline: 'Grants, donor compliance, field operations, and safeguarding',
    description:
      'Pre-configured for foundations, humanitarian orgs, and advocacy nonprofits managing donor-restricted funds, field logistics, and volunteer teams.',
    accentColor: '#059669',
    modules: [
      {
        name: 'Grants & Programs',
        code: 'GRT',
        description: 'Program disbursements, grant sub-awards, and community activity budgets',
        categories: [
          {
            name: 'Program Disbursements',
            code: 'PRG_DISB',
            description: 'Field activity funds and beneficiary support disbursements',
            requestTypes: [
              { name: 'Field Activity Advance', codePrefix: 'FAA', description: 'Cash advance for community outreach or field mission', workflowType: 'finance', handlerRoleLabel: 'Grants Finance Officer' },
              { name: 'Grant Sub-Award Release', codePrefix: 'GSA', description: 'Milestone disbursement to local implementing partner', workflowType: 'finance', handlerRoleLabel: 'Program Director' },
            ],
          },
          {
            name: 'Monitoring & Evaluation',
            code: 'ME_EVAL',
            description: 'Baseline surveys, impact audits, and donor reporting requests',
            requestTypes: [
              { name: 'Field Survey Logistics', codePrefix: 'FSL', description: 'Enumerator stipends and survey transport request', workflowType: 'standard', handlerRoleLabel: 'M&E Lead' },
            ],
          },
        ],
      },
      {
        name: 'Field Logistics & Procurement',
        code: 'FLD',
        description: 'Relief supplies, fleet dispatch, and regional office procurement',
        categories: [
          {
            name: 'Relief & Program Supplies',
            code: 'REL_SUP',
            description: 'Purchase orders for field kits, medical packs, and educational materials',
            requestTypes: [
              { name: 'Field Supply Requisition', codePrefix: 'FSR', description: 'Procurement of program kits or relief materials', workflowType: 'finance', handlerRoleLabel: 'Procurement Officer' },
              { name: 'Vehicle & Fleet Dispatch', codePrefix: 'VFD', description: 'Request field vehicle allocation and fuel voucher', workflowType: 'standard', handlerRoleLabel: 'Logistics Coordinator' },
            ],
          },
        ],
      },
      {
        name: 'People & Volunteers',
        code: 'VOL',
        description: 'Staff welfare, volunteer onboarding, and safeguarding clearances',
        categories: [
          {
            name: 'Volunteer & Staff Support',
            code: 'VOL_SUP',
            description: 'Stipends, per diem, and safeguarding background checks',
            requestTypes: [
              { name: 'Volunteer Stipend Claim', codePrefix: 'VSC', description: 'Monthly transport and meal stipend for active volunteers', workflowType: 'hr', handlerRoleLabel: 'Volunteer Coordinator' },
              { name: 'Field Travel Per Diem', codePrefix: 'FPD', description: 'Travel allowance and accommodation for field deployment', workflowType: 'finance', handlerRoleLabel: 'HR & Admin Manager' },
            ],
          },
        ],
      },
    ],
    taxonomies: [
      {
        key: 'donor_source',
        name: 'Donor / Funding Source',
        description: 'Tracks which donor or grant pool funds a request or project',
        module: 'finance',
        renderType: 'select',
        terms: [
          { value: 'unrestricted', label: 'Unrestricted Core Funds' },
          { value: 'bilateral_grant', label: 'Bilateral / Institutional Grant' },
          { value: 'foundation', label: 'Private Foundation' },
          { value: 'corporate_csr', label: 'Corporate CSR' },
          { value: 'individual_donors', label: 'Individual Donors' },
        ],
      },
      {
        key: 'program_sector',
        name: 'Program Sector',
        description: 'Impact thematic area for projects and disbursements',
        module: 'projects',
        renderType: 'select',
        terms: [
          { value: 'education', label: 'Education & Youth' },
          { value: 'health', label: 'Public Health & WASH' },
          { value: 'livelihoods', label: 'Livelihoods & Agriculture' },
          { value: 'emergency_relief', label: 'Emergency Relief' },
          { value: 'advocacy', label: 'Policy & Advocacy' },
        ],
      },
      {
        key: 'field_region',
        name: 'Field Region',
        description: 'Geographic region of field operations',
        module: 'operations',
        renderType: 'select',
        terms: [
          { value: 'headquarters', label: 'Headquarters' },
          { value: 'north_hub', label: 'Northern Field Hub' },
          { value: 'south_hub', label: 'Southern Field Hub' },
          { value: 'west_hub', label: 'Western Field Hub' },
          { value: 'east_hub', label: 'Eastern Field Hub' },
        ],
      },
    ],
    groups: [
      { name: 'Program Delivery', type: 'department', description: 'Core program officers and field coordinators' },
      { name: 'Grants & M&E', type: 'team', description: 'Grant compliance, impact measurement, and donor reporting' },
      { name: 'Field Logistics', type: 'team', description: 'Supply chain, fleet, and regional warehouse coordination' },
      { name: 'Donor Relations & Fundraising', type: 'team', description: 'Partnerships, proposals, and institutional fundraising' },
      { name: 'Safeguarding & Ethics Committee', type: 'committee', description: 'Child & beneficiary safeguarding oversight' },
    ],
    departments: [
      { name: 'Programs & Field Operations', code: 'NGO_PRG', description: 'Direct program implementation and community outreach' },
      { name: 'Grants & Compliance', code: 'NGO_GRT', description: 'Donor reporting, sub-award management, and audits' },
      { name: 'Finance & Administration', code: 'NGO_FIN', description: 'Fund accounting, procurement, and office operations' },
      { name: 'People & Volunteer Management', code: 'NGO_HR', description: 'Staff HR, volunteer coordination, and safeguarding' },
      { name: 'Partnerships & Communications', code: 'NGO_COM', description: 'Fundraising, media, and stakeholder engagement' },
    ],
  },
  {
    key: 'tech_startup',
    name: 'Tech Startup & SaaS',
    industry: 'Technology & Software',
    tagline: 'Cloud spend, SaaS tools, engineering squads, and fast ops',
    description:
      'Built for high-velocity software startups managing cloud infrastructure, SaaS subscriptions, engineering hardware, and remote-first teams.',
    accentColor: '#2563eb',
    modules: [
      {
        name: 'Engineering & Cloud',
        code: 'ENG',
        description: 'Cloud infrastructure, developer tooling, and security reviews',
        categories: [
          {
            name: 'Cloud & Infrastructure',
            code: 'CLD_INF',
            description: 'AWS/GCP/Azure quota increases, domains, and hosting spend',
            requestTypes: [
              { name: 'Cloud Budget Increase', codePrefix: 'CBI', description: 'Request additional cloud spend or reserved instances', workflowType: 'finance', handlerRoleLabel: 'VP Engineering / CTO' },
              { name: 'Security & Access Request', codePrefix: 'SAR', description: 'Production IAM, VPN, or repository elevation request', workflowType: 'standard', handlerRoleLabel: 'Security Lead' },
            ],
          },
          {
            name: 'Developer Hardware & Setup',
            code: 'DEV_HW',
            description: 'Laptops, monitors, and remote workstation equipment',
            requestTypes: [
              { name: 'Equipment & Laptop Request', codePrefix: 'EQP', description: 'New hire or replacement engineering hardware', workflowType: 'finance', handlerRoleLabel: 'IT & Ops' },
            ],
          },
        ],
      },
      {
        name: 'SaaS & Vendors',
        code: 'SAAS',
        description: 'Software licenses, API subscriptions, and vendor onboarding',
        categories: [
          {
            name: 'Software Subscriptions',
            code: 'SW_SUB',
            description: 'Team seat upgrades and new SaaS tool approvals',
            requestTypes: [
              { name: 'New SaaS Tool Approval', codePrefix: 'STA', description: 'Approve recurring software license or API plan', workflowType: 'finance', handlerRoleLabel: 'Finance Ops' },
            ],
          },
        ],
      },
      {
        name: 'People & Growth',
        code: 'PPL',
        description: 'Hiring requisitions, learning stipends, and marketing campaigns',
        categories: [
          {
            name: 'Team & Culture',
            code: 'TM_CUL',
            description: 'Learning budgets, offsites, and headcount approvals',
            requestTypes: [
              { name: 'Learning & Conference Stipend', codePrefix: 'LCS', description: 'Course, book, or tech conference reimbursement', workflowType: 'hr', handlerRoleLabel: 'People Ops' },
              { name: 'Headcount Requisition', codePrefix: 'HCR', description: 'Open a new engineering, product, or GTM role', workflowType: 'hr', handlerRoleLabel: 'Founders / People Lead' },
            ],
          },
          {
            name: 'Growth & Marketing Spend',
            code: 'MKT_SP',
            description: 'Paid acquisition, sponsorships, and event budgets',
            requestTypes: [
              { name: 'Campaign Budget Request', codePrefix: 'CBR', description: 'Paid ads, content production, or event sponsorship', workflowType: 'finance', handlerRoleLabel: 'Head of Growth' },
            ],
          },
        ],
      },
    ],
    taxonomies: [
      {
        key: 'product_area',
        name: 'Product Area',
        description: 'Product surface or platform domain',
        module: 'projects',
        renderType: 'select',
        terms: [
          { value: 'core_platform', label: 'Core Platform' },
          { value: 'web_app', label: 'Web Application' },
          { value: 'mobile_app', label: 'Mobile App' },
          { value: 'api_integrations', label: 'API & Integrations' },
          { value: 'ai_data', label: 'AI & Data Pipeline' },
        ],
      },
      {
        key: 'expense_bucket',
        name: 'Startup Expense Bucket',
        description: 'Burn-rate classification for finance reporting',
        module: 'finance',
        renderType: 'select',
        terms: [
          { value: 'cloud_cogs', label: 'Cloud & COGS' },
          { value: 'saas_tools', label: 'SaaS & Productivity' },
          { value: 'gtm_marketing', label: 'GTM & Marketing' },
          { value: 'hardware_it', label: 'Hardware & IT' },
          { value: 'team_offsite', label: 'Team & Culture' },
        ],
      },
      {
        key: 'sprint_priority',
        name: 'Priority Tier',
        description: 'Urgency classification for tasks and internal requests',
        module: 'tasks',
        renderType: 'select',
        terms: [
          { value: 'p0_blocker', label: 'P0 — Launch Blocker' },
          { value: 'p1_high', label: 'P1 — Current Sprint' },
          { value: 'p2_normal', label: 'P2 — Backlog' },
          { value: 'p3_icebox', label: 'P3 — Nice to Have' },
        ],
      },
    ],
    groups: [
      { name: 'Core Engineering', type: 'squad', description: 'Backend, frontend, and infrastructure engineers' },
      { name: 'Product & Design', type: 'squad', description: 'Product managers, UX designers, and researchers' },
      { name: 'DevOps & Security', type: 'squad', description: 'Cloud reliability, CI/CD, and security compliance' },
      { name: 'Growth & Marketing', type: 'team', description: 'Demand generation, content, and brand' },
      { name: 'Customer Success & Support', type: 'team', description: 'Onboarding, support, and account retention' },
    ],
    departments: [
      { name: 'Engineering', code: 'TECH_ENG', description: 'Software architecture, platform, and QA' },
      { name: 'Product & Design', code: 'TECH_PRD', description: 'Product strategy, design systems, and UX' },
      { name: 'Growth & Revenue', code: 'TECH_GTM', description: 'Sales, marketing, and partnerships' },
      { name: 'Customer Experience', code: 'TECH_CX', description: 'Onboarding, technical support, and success' },
      { name: 'Operations & People', code: 'TECH_OPS', description: 'Finance, legal, and people operations' },
    ],
  },
  {
    key: 'consulting_agency',
    name: 'Consulting & Agency',
    industry: 'Professional Services',
    tagline: 'Client engagements, billable expenses, and practice groups',
    description:
      'Tailored for management consultancies, law/advisory firms, and creative agencies tracking client-billable expenses, staffing, and proposals.',
    accentColor: '#7c3aed',
    modules: [
      {
        name: 'Client Delivery',
        code: 'CLI',
        description: 'Billable expenses, client travel, and subcontractor engagement',
        categories: [
          {
            name: 'Billable Client Expenses',
            code: 'BIL_EXP',
            description: 'Reimbursable travel, workshops, and client deliverables',
            requestTypes: [
              { name: 'Client Travel & Lodging', codePrefix: 'CTL', description: 'Billable flights, hotel, and transport for client site', workflowType: 'finance', handlerRoleLabel: 'Engagement Partner' },
              { name: 'Freelancer / Subcontractor PO', codePrefix: 'SUB', description: 'External specialist or creative contractor engagement', workflowType: 'finance', handlerRoleLabel: 'Practice Operations' },
            ],
          },
        ],
      },
      {
        name: 'Proposals & Business Dev',
        code: 'BIZ',
        description: 'Pitch budgets, RFP support, and client hospitality',
        categories: [
          {
            name: 'Pitch & RFP Support',
            code: 'RFP_SUP',
            description: 'Research tools, prototype budgets, and bid expenses',
            requestTypes: [
              { name: 'Pitch Production Budget', codePrefix: 'PPB', description: 'Design, print, or research spend for new business pitch', workflowType: 'finance', handlerRoleLabel: 'Managing Partner' },
            ],
          },
        ],
      },
      {
        name: 'Practice & Staffing',
        code: 'PRC',
        description: 'Resource allocation, certifications, and practice tools',
        categories: [
          {
            name: 'Resource & Skills',
            code: 'RES_SKL',
            description: 'Staffing transfers and professional certification fees',
            requestTypes: [
              { name: 'Certification & Training Fee', codePrefix: 'CTF', description: 'Professional license, MBA module, or industry exam fee', workflowType: 'hr', handlerRoleLabel: 'Practice Lead' },
            ],
          },
        ],
      },
    ],
    taxonomies: [
      {
        key: 'billing_type',
        name: 'Billing Classification',
        description: 'Determines whether costs are rechargeable to a client',
        module: 'finance',
        renderType: 'select',
        terms: [
          { value: 'client_billable', label: 'Client Billable' },
          { value: 'fixed_fee_included', label: 'Included in Fixed Fee' },
          { value: 'internal_non_billable', label: 'Internal / Non-Billable' },
          { value: 'business_dev', label: 'Business Development' },
        ],
      },
      {
        key: 'practice_area',
        name: 'Practice Area',
        description: 'Service line or advisory practice',
        module: 'projects',
        renderType: 'select',
        terms: [
          { value: 'strategy', label: 'Strategy & Advisory' },
          { value: 'digital_transform', label: 'Digital Transformation' },
          { value: 'brand_creative', label: 'Brand & Creative' },
          { value: 'risk_compliance', label: 'Risk & Compliance' },
        ],
      },
    ],
    groups: [
      { name: 'Strategy & Advisory', type: 'practice', description: 'Consultants and engagement leads' },
      { name: 'Creative & Production Studio', type: 'practice', description: 'Designers, copywriters, and producers' },
      { name: 'Account Management', type: 'team', description: 'Client partners and account directors' },
      { name: 'Practice Operations', type: 'team', description: 'Resource planning, billing, and utilization' },
    ],
    departments: [
      { name: 'Advisory & Consulting', code: 'AGN_ADV', description: 'Client strategy and delivery teams' },
      { name: 'Creative & Digital', code: 'AGN_CRV', description: 'Design, branding, and digital builds' },
      { name: 'Client Services & BD', code: 'AGN_BD', description: 'Account growth, proposals, and relationships' },
      { name: 'Finance & Practice Ops', code: 'AGN_OPS', description: 'Invoicing, utilization, and HR' },
    ],
  },
  {
    key: 'healthcare_clinic',
    name: 'Healthcare & Clinic',
    industry: 'Healthcare & Medical Services',
    tagline: 'Medical supplies, clinical compliance, and shift operations',
    description:
      'Designed for clinics, hospitals, and diagnostics centers managing medical consumables, equipment maintenance, licensing, and clinical shifts.',
    accentColor: '#e11d48',
    modules: [
      {
        name: 'Clinical Supplies & Pharmacy',
        code: 'MED',
        description: 'Medical consumables, pharmacy restocking, and lab reagents',
        categories: [
          {
            name: 'Medical & Lab Procurement',
            code: 'MED_PRC',
            description: 'Approved vendor orders for clinical and diagnostic items',
            requestTypes: [
              { name: 'Pharmacy & Consumables Restock', codePrefix: 'PHR', description: 'Replenish essential drugs or clinical consumables', workflowType: 'finance', handlerRoleLabel: 'Chief Pharmacist' },
              { name: 'Biomedical Equipment Repair', codePrefix: 'BIO', description: 'Calibration or urgent repair of diagnostic equipment', workflowType: 'standard', handlerRoleLabel: 'Facilities & Biomed Lead' },
            ],
          },
        ],
      },
      {
        name: 'Compliance & Quality',
        code: 'QAC',
        description: 'Regulatory renewals, clinical audits, and safety incidents',
        categories: [
          {
            name: 'Licensing & Safety',
            code: 'LIC_SAF',
            description: 'Practitioner licenses, accreditation, and safety reports',
            requestTypes: [
              { name: 'License Renewal Reimbursement', codePrefix: 'LRR', description: 'Annual medical board or nursing council renewal', workflowType: 'hr', handlerRoleLabel: 'Clinical Compliance Officer' },
              { name: 'Clinical Incident Report', codePrefix: 'CIR', description: 'Log and route a patient safety or equipment incident', workflowType: 'standard', handlerRoleLabel: 'Quality Assurance Lead' },
            ],
          },
        ],
      },
      {
        name: 'Clinical HR & Shifts',
        code: 'CLH',
        description: 'Locum coverage, shift swaps, and CME training',
        categories: [
          {
            name: 'Shift & Locum Coverage',
            code: 'SHF_LOC',
            description: 'Temporary clinician engagement and overtime authorization',
            requestTypes: [
              { name: 'Locum Shift Authorization', codePrefix: 'LSA', description: 'Approve external doctor or nurse shift coverage', workflowType: 'hr', handlerRoleLabel: 'Medical Director' },
            ],
          },
        ],
      },
    ],
    taxonomies: [
      {
        key: 'clinical_unit',
        name: 'Clinical Unit',
        description: 'Hospital or clinic care unit',
        module: 'operations',
        renderType: 'select',
        terms: [
          { value: 'outpatient', label: 'Outpatient Clinic' },
          { value: 'emergency', label: 'Emergency & Triage' },
          { value: 'pharmacy', label: 'Pharmacy' },
          { value: 'diagnostics_lab', label: 'Diagnostics & Lab' },
          { value: 'inpatient', label: 'Inpatient Ward' },
        ],
      },
      {
        key: 'supply_class',
        name: 'Supply Classification',
        description: 'Inventory and procurement category for clinical items',
        module: 'finance',
        renderType: 'select',
        terms: [
          { value: 'pharmaceuticals', label: 'Pharmaceuticals' },
          { value: 'consumables', label: 'Clinical Consumables & PPE' },
          { value: 'lab_reagents', label: 'Lab Reagents' },
          { value: 'biomedical_asset', label: 'Biomedical Equipment' },
        ],
      },
    ],
    groups: [
      { name: 'Clinical Care & Physicians', type: 'department', description: 'Doctors, specialists, and clinical officers' },
      { name: 'Nursing & Triage', type: 'department', description: 'Registered nurses and patient care staff' },
      { name: 'Pharmacy & Diagnostics Lab', type: 'team', description: 'Pharmacists and lab scientists' },
      { name: 'Quality & Infection Control', type: 'committee', description: 'Clinical governance and accreditation' },
      { name: 'Patient Administration & Billing', type: 'team', description: 'Front desk, HMO claims, and records' },
    ],
    departments: [
      { name: 'Clinical Services', code: 'HLT_CLN', description: 'Physicians, consultations, and medical care' },
      { name: 'Nursing & Patient Care', code: 'HLT_NRS', description: 'Ward nursing, triage, and shift rosters' },
      { name: 'Pharmacy & Laboratory', code: 'HLT_PHM', description: 'Dispensing, inventory, and diagnostics' },
      { name: 'Health Administration & HMO', code: 'HLT_ADM', description: 'Patient records, insurance claims, and billing' },
    ],
  },
  {
    key: 'education_school',
    name: 'Education & Academy',
    industry: 'Education & Training',
    tagline: 'Academic affairs, campus operations, and student services',
    description:
      'Structured for schools, universities, and training academies managing curriculum budgets, campus maintenance, faculty HR, and student programs.',
    accentColor: '#d97706',
    modules: [
      {
        name: 'Academic Affairs',
        code: 'ACA',
        description: 'Curriculum materials, lab supplies, and exam administration',
        categories: [
          {
            name: 'Teaching & Lab Resources',
            code: 'TCH_RES',
            description: 'Textbooks, lab apparatus, and digital learning licenses',
            requestTypes: [
              { name: 'Classroom Material Requisition', codePrefix: 'CMR', description: 'Request textbooks, lab kits, or teaching aids', workflowType: 'finance', handlerRoleLabel: 'Dean / Academic Head' },
              { name: 'Field Trip & Excursion Approval', codePrefix: 'FTA', description: 'Student excursion logistics, safety, and budget sign-off', workflowType: 'standard', handlerRoleLabel: 'Vice Principal / Dean' },
            ],
          },
        ],
      },
      {
        name: 'Campus & Facilities',
        code: 'CMP',
        description: 'Maintenance work orders, ICT labs, and event venues',
        categories: [
          {
            name: 'Maintenance & ICT',
            code: 'MNT_ICT',
            description: 'Classroom repairs, power, and campus network upkeep',
            requestTypes: [
              { name: 'Campus Maintenance Request', codePrefix: 'MNT', description: 'Facility repair, plumbing, electrical, or furniture fix', workflowType: 'standard', handlerRoleLabel: 'Facilities Manager' },
            ],
          },
        ],
      },
      {
        name: 'Bursary & Faculty HR',
        code: 'BRS',
        description: 'Scholarships, faculty development, and administrative claims',
        categories: [
          {
            name: 'Faculty & Student Funding',
            code: 'FAC_FND',
            description: 'Research grants, stipends, and workshop sponsorships',
            requestTypes: [
              { name: 'Faculty Development Grant', codePrefix: 'FDG', description: 'Conference, research, or certification support for educators', workflowType: 'hr', handlerRoleLabel: 'Bursar / HR Lead' },
            ],
          },
        ],
      },
    ],
    taxonomies: [
      {
        key: 'academic_term',
        name: 'Academic Term',
        description: 'School term or semester tagging',
        module: 'projects',
        renderType: 'select',
        terms: [
          { value: 'term_1', label: 'First Term / Fall' },
          { value: 'term_2', label: 'Second Term / Spring' },
          { value: 'term_3', label: 'Third Term / Summer' },
        ],
      },
      {
        key: 'campus_zone',
        name: 'Campus Zone',
        description: 'Building or facility area for maintenance and requests',
        module: 'operations',
        renderType: 'select',
        terms: [
          { value: 'main_block', label: 'Main Academic Block' },
          { value: 'science_labs', label: 'Science & ICT Labs' },
          { value: 'library', label: 'Library & Media Center' },
          { value: 'admin_wing', label: 'Administration Wing' },
          { value: 'sports_grounds', label: 'Sports & Hostels' },
        ],
      },
    ],
    groups: [
      { name: 'Faculty & Teaching Staff', type: 'department', description: 'Lecturers, teachers, and department heads' },
      { name: 'Academic Senate & Curriculum', type: 'committee', description: 'Curriculum standards and exam review' },
      { name: 'Admissions & Registrar', type: 'team', description: 'Student enrollment, transcripts, and records' },
      { name: 'Campus Facilities & ICT', type: 'team', description: 'Maintenance, security, and IT labs' },
      { name: 'Bursary & Finance', type: 'team', description: 'Tuition billing, payroll, and procurement' },
    ],
    departments: [
      { name: 'Academics & Instruction', code: 'EDU_ACA', description: 'Faculty, curriculum, and student learning' },
      { name: 'Student Affairs & Admissions', code: 'EDU_STU', description: 'Enrollment, counseling, and student life' },
      { name: 'Bursary & Finance', code: 'EDU_FIN', description: 'Fee collections, scholarships, and budgets' },
      { name: 'Campus Operations & IT', code: 'EDU_OPS', description: 'Facilities, labs, and campus infrastructure' },
    ],
  },
  {
    key: 'corporate_enterprise',
    name: 'Corporate & Enterprise',
    industry: 'Multi-Department Enterprise',
    tagline: 'Finance, procurement, HR, IT, legal, and facilities governance',
    description:
      'Complete enterprise baseline with tiered finance vouchers, procurement requisitions, IT service requests, legal review, and corporate departments.',
    accentColor: '#334155',
    modules: [
      {
        name: 'Finance & Procurement',
        code: 'FIN',
        description: 'Payment vouchers, purchase requisitions, and expense retirements',
        categories: [
          {
            name: 'Payment & Expense Vouchers',
            code: 'PAY_VCH',
            description: 'Vendor payments, imprest, and staff reimbursements',
            requestTypes: [
              { name: 'Payment Voucher', codePrefix: 'PV', description: 'Standard vendor or supplier disbursement voucher', workflowType: 'finance', handlerRoleLabel: 'Finance Controller' },
              { name: 'Expense Reimbursement', codePrefix: 'EXP', description: 'Reimburse approved out-of-pocket business expenses', workflowType: 'finance', handlerRoleLabel: 'Accounts Payable' },
            ],
          },
          {
            name: 'Procurement & Vendors',
            code: 'PRC_VND',
            description: 'Capital expenditures and competitive vendor sourcing',
            requestTypes: [
              { name: 'Purchase Requisition', codePrefix: 'PRQ', description: 'Formal procurement request for goods or services', workflowType: 'finance', handlerRoleLabel: 'Procurement Manager' },
            ],
          },
        ],
      },
      {
        name: 'IT & Facilities',
        code: 'ITF',
        description: 'Corporate IT assets, access provisioning, and office facilities',
        categories: [
          {
            name: 'IT Service Desk',
            code: 'IT_DSK',
            description: 'Hardware provisioning, software access, and support',
            requestTypes: [
              { name: 'IT Asset & Access Request', codePrefix: 'ITA', description: 'Laptop, software seat, or enterprise system access', workflowType: 'standard', handlerRoleLabel: 'IT Service Manager' },
            ],
          },
        ],
      },
      {
        name: 'Human Resources & Legal',
        code: 'HRL',
        description: 'Recruitment, staff welfare, and contract legal reviews',
        categories: [
          {
            name: 'People & Legal Governance',
            code: 'PPL_LEG',
            description: 'Hiring approvals, training, and vendor contract reviews',
            requestTypes: [
              { name: 'Contract Legal Review', codePrefix: 'CLR', description: 'Submit NDA, MSA, or vendor contract for legal sign-off', workflowType: 'standard', handlerRoleLabel: 'General Counsel' },
              { name: 'Training & Development Request', codePrefix: 'TDR', description: 'Request approval for staff workshop or certification', workflowType: 'hr', handlerRoleLabel: 'HR Business Partner' },
            ],
          },
        ],
      },
    ],
    taxonomies: [
      {
        key: 'cost_center',
        name: 'Cost Center',
        description: 'Corporate budget unit for accounting and reporting',
        module: 'finance',
        renderType: 'select',
        terms: [
          { value: 'cc_exec', label: 'CC-100 Executive Office' },
          { value: 'cc_fin', label: 'CC-200 Finance & Treasury' },
          { value: 'cc_ops', label: 'CC-300 Operations' },
          { value: 'cc_hr', label: 'CC-400 Human Resources' },
          { value: 'cc_it', label: 'CC-500 Enterprise IT' },
          { value: 'cc_sales', label: 'CC-600 Commercial & Sales' },
        ],
      },
      {
        key: 'risk_level',
        name: 'Risk & Compliance Tier',
        description: 'Governance risk classification for contracts and audits',
        module: 'operations',
        renderType: 'select',
        terms: [
          { value: 'low', label: 'Low Risk' },
          { value: 'medium', label: 'Medium Risk' },
          { value: 'high', label: 'High Risk — Board / Legal Review' },
        ],
      },
    ],
    groups: [
      { name: 'Executive Leadership', type: 'committee', description: 'C-suite and senior leadership' },
      { name: 'Finance & Treasury', type: 'department', description: 'Accounting, budgeting, and disbursements' },
      { name: 'People Operations', type: 'department', description: 'Talent, payroll, and employee relations' },
      { name: 'Enterprise IT & Security', type: 'department', description: 'Infrastructure, helpdesk, and cybersecurity' },
      { name: 'Legal & Compliance', type: 'department', description: 'Contracts, governance, and regulatory affairs' },
      { name: 'Procurement Committee', type: 'committee', description: 'Vendor evaluation and capital approvals' },
    ],
    departments: [
      { name: 'Executive Management', code: 'CORP_EXE', description: 'Corporate strategy and leadership' },
      { name: 'Finance & Accounts', code: 'CORP_FIN', description: 'Treasury, AP/AR, and financial reporting' },
      { name: 'Human Resources', code: 'CORP_HR', description: 'Recruitment, payroll, and employee lifecycle' },
      { name: 'Information Technology', code: 'CORP_IT', description: 'Enterprise systems, hardware, and security' },
      { name: 'Legal & Risk', code: 'CORP_LEG', description: 'Contracts, compliance, and risk management' },
      { name: 'Operations & Facilities', code: 'CORP_OPS', description: 'Procurement, fleet, and office administration' },
    ],
  },
];

export function findOrganizationTemplate(key: string): OrganizationSeedTemplate | undefined {
  return ORGANIZATION_SEED_TEMPLATES.find((t) => t.key === key.trim().toLowerCase());
}

export function serializeTemplateSummary(t: OrganizationSeedTemplate) {
  const categoryCount = t.modules.reduce((acc, m) => acc + m.categories.length, 0);
  const requestTypeCount = t.modules.reduce(
    (acc, m) => acc + m.categories.reduce((cAcc, c) => cAcc + c.requestTypes.length, 0),
    0,
  );
  return {
    key: t.key,
    name: t.name,
    industry: t.industry,
    tagline: t.tagline,
    description: t.description,
    accent_color: t.accentColor,
    counts: {
      modules: t.modules.length,
      categories: categoryCount,
      request_types: requestTypeCount,
      taxonomies: t.taxonomies.length,
      groups: t.groups.length,
      departments: t.departments.length,
    },
    preview: {
      modules: t.modules.map((m) => ({
        name: m.name,
        code: m.code,
        categories: m.categories.map((c) => ({
          name: c.name,
          request_types: c.requestTypes.map((rt) => rt.name),
        })),
      })),
      taxonomies: t.taxonomies.map((tx) => ({
        key: tx.key,
        name: tx.name,
        terms: tx.terms.map((term) => term.label),
      })),
      groups: t.groups.map((g) => ({ name: g.name, type: g.type })),
      departments: t.departments.map((d) => ({ name: d.name, code: d.code })),
    },
  };
}
