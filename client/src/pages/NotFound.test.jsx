import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NotFound from "./NotFound";

test("shows the missing path and a way home", () => {
  render(
    <MemoryRouter initialEntries={["/no/such/page"]}>
      <NotFound />
    </MemoryRouter>
  );
  expect(screen.getByText("Page not found")).toBeInTheDocument();
  expect(screen.getByText("/no/such/page")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /home page/i })).toHaveAttribute("href", "/home");
});
