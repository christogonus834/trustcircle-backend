// Fetch every row in bounded pages instead of relying on Supabase's default row cap.
// A hard ceiling prevents unbounded memory use in operational reporting endpoints.
async function fetchAllRows(queryFactory, { pageSize = 1000, maxRows = 50000 } = {}) {
  const rows = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await queryFactory().range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new Error(`Operational report exceeded the ${maxRows} row safety limit. Narrow the reporting period or export in smaller batches.`);
}
module.exports = { fetchAllRows };
