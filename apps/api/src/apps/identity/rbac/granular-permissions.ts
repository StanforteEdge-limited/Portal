export interface GranularPermissionSpec {
  slug: string;
  name: string;
  module: string;
  description: string;
}

/**
 * Granular permissions catalog synced idempotently into `sta_permissions`
 * (global template rows, `tenant_id IS NULL`) so admins can assign fine-grained
 * access directly to individual employees or custom roles — e.g. granting
 * `users.create` without full `users.manage`.
 */
export const GRANULAR_PERMISSIONS_CATALOG: GranularPermissionSpec[] = [
  // Users
  { slug: 'users.view', name: 'View Users', module: 'users', description: 'View staff directory and user accounts' },
  { slug: 'users.create', name: 'Create Users', module: 'users', description: 'Create and onboard new employee accounts' },
  { slug: 'users.update', name: 'Edit Users', module: 'users', description: 'Update user profile details and status' },
  { slug: 'users.invite', name: 'Send User Invites', module: 'users', description: 'Send activation invitations and password resets' },
  { slug: 'users.deactivate', name: 'Deactivate Users', module: 'users', description: 'Suspend or deactivate employee accounts' },
  { slug: 'users.manage', name: 'Full User Management', module: 'users', description: 'Full access to create, edit, invite, and manage all users' },

  // Roles & Permissions
  { slug: 'roles.view', name: 'View Roles & Permissions', module: 'roles', description: 'Inspect security roles and permission sets' },
  { slug: 'roles.assign', name: 'Assign Roles & Permissions', module: 'roles', description: 'Assign roles or direct permissions to employees' },
  { slug: 'roles.manage', name: 'Manage Roles & Permissions', module: 'roles', description: 'Create, edit, and delete security roles' },

  // Finance
  { slug: 'finance.view', name: 'View Ledgers & Budgets', module: 'finance', description: 'Read-only access to financial ledgers, budgets, and reports' },
  { slug: 'finance.budgets.manage', name: 'Manage Budgets', module: 'finance', description: 'Create and revise departmental or project budgets' },
  { slug: 'finance.vouchers.approve', name: 'Approve Payment Vouchers', module: 'finance', description: 'Approve payment vouchers and expense claims' },
  { slug: 'finance.disburse', name: 'Disburse Funds', module: 'finance', description: 'Execute disbursements and record payouts' },
  { slug: 'finance.manage', name: 'Full Finance Management', module: 'finance', description: 'Complete access to financial ledger, budgets, and disbursements' },

  // HR & Payroll
  { slug: 'employees.view', name: 'View Employees (HR)', module: 'hr', description: 'View HR employee directory and employment records' },
  { slug: 'employees.manage', name: 'Manage Employees (HR)', module: 'hr', description: 'Onboard, edit, and manage HR employee records' },
  { slug: 'hr.employees.view', name: 'View Employee Records', module: 'hr', description: 'View HR employee profiles and employment details' },
  { slug: 'hr.employees.create', name: 'Onboard / Create Employees', module: 'hr', description: 'Convert IT-provisioned user accounts into HR employee records' },
  { slug: 'hr.employees.update', name: 'Edit Employee Records', module: 'hr', description: 'Update employee job titles, departments, and HR details' },
  { slug: 'leave.approve', name: 'Approve Leave Requests', module: 'hr', description: 'Approve or reject staff leave applications' },
  { slug: 'payroll.view', name: 'View Payroll', module: 'hr', description: 'View payroll runs and payslips' },
  { slug: 'payroll.run', name: 'Run & Authorize Payroll', module: 'hr', description: 'Generate and authorize payroll runs' },

  // Requests & Approvals
  { slug: 'requests.create', name: 'Submit Requests', module: 'requests', description: 'Create and submit internal requisitions and vouchers' },
  { slug: 'requests.view_all', name: 'View All Requests', module: 'requests', description: 'View organization-wide requests across teams' },
  { slug: 'requests.approve', name: 'Approve Requests', module: 'requests', description: 'Approve or return pending staff requests' },
  { slug: 'requests.manage', name: 'Manage Request Settings', module: 'requests', description: 'Configure request modules, categories, and types' },

  // Projects & Tasks
  { slug: 'projects.view', name: 'View Projects', module: 'projects', description: 'View organization projects and milestones' },
  { slug: 'projects.create', name: 'Create Projects', module: 'projects', description: 'Create new projects and initiatives' },
  { slug: 'projects.manage', name: 'Manage All Projects', module: 'projects', description: 'Edit, archive, and manage all workspace projects' },
  { slug: 'tasks.create', name: 'Create Tasks', module: 'tasks', description: 'Create tasks and work items' },
  { slug: 'tasks.assign', name: 'Assign Staff Tasks', module: 'tasks', description: 'Assign tasks to any team member' },
  { slug: 'tasks.manage', name: 'Manage All Tasks', module: 'tasks', description: 'Full control over workspace tasks and boards' },

  // Documents & Policies
  { slug: 'documents.view', name: 'View Documents', module: 'documents', description: 'Read shared workspace documents and policies' },
  { slug: 'documents.upload', name: 'Upload Documents', module: 'documents', description: 'Upload files and documents to the workspace' },
  { slug: 'documents.manage', name: 'Manage Documents', module: 'documents', description: 'Organize, update, and delete workspace documents' },
  { slug: 'policies.publish', name: 'Publish Policies', module: 'documents', description: 'Create and publish company policies for acknowledgement' },
];
