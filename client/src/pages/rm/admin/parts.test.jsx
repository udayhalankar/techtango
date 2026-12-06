import React from "react";
import { render, screen } from "@testing-library/react";
import { BarList, StatTile, fmtMoney, pretty } from "./parts";

jest.mock("../../../services/api", () => ({ __esModule: true, default: { get: jest.fn() } }));

test("BarList shows each label and value, with share on hover", () => {
  render(<BarList rows={[{ label: "Request_Closed", n: 3 }, { label: "Assigned", n: 1 }]} />);
  expect(screen.getByText("Request Closed")).toBeInTheDocument();
  expect(screen.getByText("3")).toBeInTheDocument();
  expect(screen.getByTitle("Request Closed: 3 (75%)")).toBeInTheDocument();
});

test("BarList shows the empty message with no rows", () => {
  render(<BarList rows={[]} empty="Nothing here" />);
  expect(screen.getByText("Nothing here")).toBeInTheDocument();
});

test("StatTile shows a dash when the value is missing", () => {
  render(<StatTile label="Files" value={undefined} />);
  expect(screen.getByText("Files")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
});

test("formatters", () => {
  expect(pretty("Ready_for_Delivery")).toBe("Ready for Delivery");
  expect(fmtMoney(12)).toMatch(/12[.,]00/);
});
