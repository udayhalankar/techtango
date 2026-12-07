import { buildChartData, buildPieData, valueOf } from "./chartData";
import { databaseName, typedName } from "../../../../components/DatabaseNameField";

jest.mock("../../../../services/api", () => ({ __esModule: true, default: { get: jest.fn() } }));

const rows = [
  { country: "India", customer: "Abbott Healthcare", amount: "1,000", day: "2026-01-02T10:00:00Z" },
  { country: "India", customer: "Abbott Health", amount: 500, day: "2026-01-02T12:00:00Z" },
  { country: "UAE", customer: "St. Louis", amount: null, day: "2026-01-03T10:00:00Z" },
  { country: "Argentina", customer: "", amount: 30, day: null },
];

test("grouping by the x-axis field gives every name one value", () => {
  const { data, series } = buildChartData(rows, { xField: "country", yField: "amount", groupBy: "country", aggregate: "count" });
  expect(series).toEqual(["Count"]);
  expect(data.map((d) => [d.name, d.values.Count])).toEqual([["Argentina", 1], ["India", 2], ["UAE", 1]]);
});

test("series come from all names, not only from the first", () => {
  const { data, series } = buildChartData(rows, { xField: "country", yField: "amount", groupBy: "customer", aggregate: "sum" });
  expect(series).toEqual(["Abbott Health", "Abbott Healthcare", "St. Louis", "Unspecified"]);
  expect(valueOf("Abbott Healthcare")(data[1])).toBe(1000);
  expect(valueOf("St. Louis")(data[2])).toBe(0);
});

test("average, pie data and days", () => {
  expect(buildChartData(rows, { xField: "country", yField: "amount", aggregate: "average" }).data[1].values.Average).toBe(750);
  expect(buildPieData(rows, { xField: "country", yField: "amount", groupBy: "customer", aggregate: "sum" })).toEqual([
    { name: "Argentina", value: 30 }, { name: "India", value: 1500 }, { name: "UAE", value: 0 }]);
  expect(buildChartData(rows, { xField: "day" }, { byDay: true }).data.map((d) => d.name)).toEqual(["2026-01-02", "2026-01-03"]);
  expect(buildChartData([], { xField: "day" })).toEqual({ data: [], series: [] });
});

test("database names", () => {
  expect(databaseName("Sample DB 1234!")).toBe("sample_db_1234");
  expect(databaseName("cust_sampledb1234")).toBe("sampledb1234");
  expect(typedName("sample_")).toBe("sample_");
  expect(databaseName("تطبيق")).toBe("");
});
