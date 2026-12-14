import { sql } from 'drizzle-orm';
import { complianceInstanceWorkflow, complianceInstances } from '@/db/schema';

/**
 * WHERE condition: the compliance occurrence has not been marked "Not applicable" on its workflow
 * (`compliance_instance_workflow.stage`). The counts already skip those; the client's filing lists,
 * the filings export, reminders and the home trends use this so they skip them too. A plain SQL
 * condition, so it adds no join and no extra query.
 */
export const notMarkedNotApplicable = sql`not exists (select 1 from ${complianceInstanceWorkflow} where ${complianceInstanceWorkflow.instanceId} = ${complianceInstances.id} and ${complianceInstanceWorkflow.stage} = 'not-applicable')`;
