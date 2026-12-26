import {
  PageHeader,
  StatsGrid,
  Table,
  TableBody,
  TableCell,
  TableRow,
  ViewerPanel,
} from "@/shared/components";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("redesigned layout primitives", () => {
  it("renders a page header with inline description and actions", () => {
    render(
      <PageHeader
        actions={<button type="button">Action</button>}
        description="Inline description"
        title="Anlagendaten"
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Anlagendaten" }),
    ).toBeVisible();
    expect(screen.getByText("Inline description")).toBeVisible();
    expect(screen.getByRole("button", { name: "Action" })).toBeVisible();
  });

  it("renders a viewer panel with title and description", () => {
    render(
      <ViewerPanel description="Panel description" title="Erzeugung">
        <p>Panel content</p>
      </ViewerPanel>,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Erzeugung" }),
    ).toBeVisible();
    expect(screen.getByText("Panel description")).toBeVisible();
    expect(screen.getByText("Panel content")).toBeVisible();
  });

  it("renders KPI items with values, units and details", () => {
    render(
      <StatsGrid
        items={[
          {
            label: "Erzeugte Energie",
            value: "42",
            unit: "kWh",
            detail: "Heute",
          },
          { label: "Spitzenleistung", value: "8100", unit: "W" },
        ]}
      />,
    );
    expect(screen.getByText("Erzeugte Energie")).toBeVisible();
    expect(screen.getByText("42")).toBeVisible();
    expect(screen.getByText("kWh")).toBeVisible();
    expect(screen.getByText("Heute")).toBeVisible();
  });
});

describe("wide tables", () => {
  const table = (
    <Table>
      <TableBody>
        <TableRow>
          <TableCell>Value</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("can be scrolled with the keyboard when they do not fit", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(700);
    render(table);
    expect(screen.getByRole("table").parentElement).toHaveAttribute(
      "tabindex",
      "0",
    );
  });

  it("are no tab stop when they fit", () => {
    render(table);
    expect(screen.getByRole("table").parentElement).not.toHaveAttribute(
      "tabindex",
    );
  });
});
