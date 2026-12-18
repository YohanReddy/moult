/** Cache tags for public site data. Every mutation that changes what a site shows invalidates them. */
export const siteTag = (workspaceId: string) => `site:${workspaceId}`;
export const tenantTag = (tenantKey: string) => `tenant:${tenantKey}`;
