// Data of the charts in AI dashboards and chart applications.

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/,/g, ""));
  return Number.isNaN(n) ? null : n;
};

const VALUE_LABEL = { count: "Count", sum: "Sum", average: "Average", avg: "Average" };

const result = (stats, aggregate) => {
  if (aggregate === "sum") return stats.sum;
  if (aggregate === "average" || aggregate === "avg") return stats.numbers ? stats.sum / stats.numbers : 0;
  return stats.count;
};

/**
 * Returns { data: [{ name, values: { [series]: number } }], series: [name] }.
 * Grouping by the field of the x-axis adds nothing, so that is one series with one value for each name.
 * byDay: date and time values count as their day.
 */
export function buildChartData(rows, { xField, yField, groupBy, aggregate = "count" }, { byDay = false } = {}) {
  if (!xField) return { data: [], series: [] };
  const kind = String(aggregate || "count").toLowerCase();
  const single = VALUE_LABEL[kind] || "Count";
  const grouped = Boolean(groupBy) && groupBy !== xField;
  const series = new Set();
  const byName = new Map();

  (rows || []).forEach((row) => {
    const x = row?.[xField];
    if (x === undefined || x === null || x === "") return;
    const text = String(x);
    const name = byDay && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:/.test(text) ? text.slice(0, 10) : text;
    const g = grouped ? row?.[groupBy] : single;
    const key = g === undefined || g === null || g === "" ? "Unspecified" : String(g);
    series.add(key);
    if (!byName.has(name)) byName.set(name, new Map());
    const groups = byName.get(name);
    if (!groups.has(key)) groups.set(key, { count: 0, sum: 0, numbers: 0 });
    const stats = groups.get(key);
    stats.count += 1;
    const n = toNumber(row?.[yField]);
    if (n !== null) { stats.sum += n; stats.numbers += 1; }
  });

  const order = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  return {
    data: [...byName.keys()].sort(order).map((name) => ({
      name,
      values: Object.fromEntries([...byName.get(name)].map(([key, stats]) => [key, result(stats, kind)])),
    })),
    series: [...series].sort(order),
  };
}

/** One value for each name, whatever the grouping is. */
export function buildPieData(rows, chart, options) {
  const { data, series } = buildChartData(rows, { ...chart, groupBy: "" }, options);
  return data.map((d) => ({ name: d.name, value: d.values[series[0]] }));
}

// ---------- shared settings of the charts ----------

/** A name such as "St. Louis" is no path: read the value with a function. */
export const valueOf = (key) => (d) => d.values[key];

/** Up to 30 names are all written, slanted if there are many. */
export const xAxisProps = (count) => (count > 7 && count <= 30
  ? { interval: 0, angle: -40, textAnchor: "end", height: 80, tick: { fontSize: 11 } }
  : { tick: { fontSize: 12 } });

export const legendProps = { wrapperStyle: { maxHeight: 76, overflowY: "auto" } };

export const pieLegendProps = {
  layout: "vertical", align: "right", verticalAlign: "middle", wrapperStyle: { maxHeight: "90%", maxWidth: "45%", overflowY: "auto", fontSize: 12 },
};
