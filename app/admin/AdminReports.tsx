"use client";

import { useState } from "react";
import ExcelJS from "exceljs";
import { AlertCircle, Download, FileSpreadsheet, LockKeyhole } from "lucide-react";
import { apartmentFlats } from "@/src/lib/apartment/flat-layout";
import { formatInr, type FinancialSnapshot } from "@/src/lib/finance/public-transparency";
import type { MaintenanceFlatRecord } from "@/src/lib/finance/maintenance-client";
import { useLanguage } from "@/src/lib/language";
import styles from "./admin-reports.module.css";

type Props = {
  maintenanceRecords: MaintenanceFlatRecord[];
  billingMonth: string;
  onBillingMonthChange: (month: string) => void;
  maintenanceLoading: boolean;
  maintenanceError: { status: number; code: string; message: string } | null;
  financialSnapshot: FinancialSnapshot | null;
  financialLoading: boolean;
  financialError: boolean;
  previewSeed: number | null;
};

const unavailableReports = [
  "Staff Payments",
  "AMC & Assets",
  "Expenses & Bills",
  "Bills, Proofs & Vouchers",
];
const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const buildingIconSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><g fill="none" stroke="#FFD24A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M8 56V25l12-9v40M20 56V9h22v47M42 56V31l14-9v34M5 56h54"/><path d="M27 17h3m7 0h-3M27 25h3m7 0h-3M27 33h3m7 0h-3M27 41h3m7 0h-3M13 31h2m-2 8h2m35-1h2m-2 8h2"/></g></svg>';
const tankerIconSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><g fill="none" stroke="#0A7058" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20h34v27H5zM39 29h10l10 11v7H39zM49 29v11h10M11 47a6 6 0 1 0 12 0m20 0a6 6 0 1 0 12 0"/></g></svg>';
const waterIconSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path d="M32 6C25 18 15 28 15 39a17 17 0 0 0 34 0C49 28 39 18 32 6Z" fill="none" stroke="#0A9ED0" stroke-width="3" stroke-linejoin="round"/><path d="M24 42c1 5 4 8 9 9" fill="none" stroke="#0A9ED0" stroke-width="3" stroke-linecap="round"/></svg>';
const coinsIconSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><g fill="none" stroke="#0A7058" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="22" cy="18" rx="13" ry="5"/><path d="M9 18v7c0 3 6 5 13 5 3 0 6-.4 8-1M9 25v7c0 3 6 5 13 5 3 0 6-.4 8-1M9 32v7c0 3 6 5 13 5 3 0 6-.4 8-1M39 31c7 0 13-2 13-5v-8m-26 8c0 3 6 5 13 5s13-2 13-5m-26 7c0 3 6 5 13 5s13-2 13-5m-26 7c0 3 6 5 13 5s13-2 13-5"/></g></svg>';

type WorkbookIcons = { building: string; tanker: string; water: string; coins: string };

function svgToPng(svg: string) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("A canvas context is required to prepare workbook icons."));
        return;
      }
      context.drawImage(image, 0, 0, 64, 64);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = () => reject(new Error("A workbook icon could not be prepared."));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

async function createWorkbookIcons(): Promise<WorkbookIcons> {
  const [building, tanker, water, coins] = await Promise.all([
    svgToPng(buildingIconSvg),
    svgToPng(tankerIconSvg),
    svgToPng(waterIconSvg),
    svgToPng(coinsIconSvg),
  ]);
  return { building, tanker, water, coins };
}

function addWorkbookImage(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, image: string) {
  const imageId = workbook.addImage({
    base64: image,
    extension: "png",
  });
  sheet.addImage(imageId, {
    tl: { col: 0.3, row: 0.2 },
    ext: { width: 58, height: 58 },
  });
}

function mergeCells(sheet: ExcelJS.Worksheet, rowStart: number, columnStart: number, rowEnd: number, columnEnd: number) {
  try {
    sheet.mergeCells(rowStart, columnStart, rowEnd, columnEnd);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown merge error";
    throw new Error(`Could not merge ${sheet.name} cells ${rowStart}:${columnStart}-${rowEnd}:${columnEnd}: ${message}`);
  }
}

function excelAmount(paise: bigint): number | string {
  if (paise > BigInt(Number.MAX_SAFE_INTEGER) || paise < BigInt(Number.MIN_SAFE_INTEGER)) {
    const negative = paise < 0n;
    const absolute = negative ? -paise : paise;
    return `${negative ? "-" : ""}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
  }
  return Number(paise) / 100;
}

function styleSection(sheet: ExcelJS.Worksheet, rowIndex: number, title: string, lastColumn: number) {
  mergeCells(sheet, rowIndex, 1, rowIndex, lastColumn);
  const row = sheet.getRow(rowIndex);
  row.height = 21;
  const cell = row.getCell(1);
  cell.value = title;
  cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07523F" } };
  cell.alignment = { vertical: "middle", horizontal: "left" };
}

function styleTableHeader(sheet: ExcelJS.Worksheet, rowIndex: number, lastColumn: number) {
  const row = sheet.getRow(rowIndex);
  row.height = 20;
  row.eachCell({ includeEmpty: true }, cell => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF086C54" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { bottom: { style: "thin", color: { argb: "FFB5C8BF" } } };
  });
  sheet.autoFilter = {
    from: { row: rowIndex, column: 1 },
    to: { row: rowIndex, column: lastColumn },
  };
}

function setTitle(sheet: ExcelJS.Worksheet, columns: number, heading: string, subheading: string) {
  mergeCells(sheet, 1, 1, 1, columns);
  sheet.getRow(1).height = 32;
  sheet.getCell(1, 1).value = "MY ABODE THE SIRIUS";
  sheet.getCell(1, 1).font = { bold: true, color: { argb: "FFFFFFFF" }, size: 18 };
  sheet.getCell(1, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07523F" } };
  sheet.getCell(1, 1).alignment = { horizontal: "center", vertical: "middle" };

  mergeCells(sheet, 2, 1, 2, columns);
  sheet.getRow(2).height = 23;
  sheet.getCell(2, 1).value = heading;
  sheet.getCell(2, 1).font = { bold: true, color: { argb: "FFFFD24A" }, size: 13 };
  sheet.getCell(2, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07523F" } };
  sheet.getCell(2, 1).alignment = { horizontal: "center", vertical: "middle" };

  mergeCells(sheet, 3, 1, 3, columns);
  sheet.getRow(3).height = 19;
  sheet.getCell(3, 1).value = subheading;
  sheet.getCell(3, 1).font = { color: { argb: "FFFFFFFF" }, size: 10 };
  sheet.getCell(3, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07523F" } };
  sheet.getCell(3, 1).alignment = { horizontal: "center", vertical: "middle" };
}

function statusFill(status: MaintenanceFlatRecord["status"]) {
  if (status === "paid") return "FFE2F0D9";
  if (status === "partial") return "FFFFE8B2";
  if (status === "unpaid") return "FFFCE1E1";
  return "FFE7EAEC";
}

function previewInteger(seed: number, index: number, min: number, max: number) {
  const value = Math.imul(seed ^ (index * 104729), 2246822519) >>> 0;
  return min + value % (max - min + 1);
}

function previewDate(month: string, seed: number, index: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const day = previewInteger(seed, index, 1, 28);
  return new Date(Date.UTC(year, monthNumber - 1, day))
    .toLocaleDateString("en-GB", { timeZone: "UTC" });
}

function createWorkbookPreviewData(seed: number, month: string) {
  const tankerCount = previewInteger(seed, 1, 4, 7);
  const minutes = [0, 15, 30, 45];
  const tankers = Array.from({ length: tankerCount }, (_, index) => {
    const hour = previewInteger(seed, index + 10, 7, 16);
    const hour12 = hour % 12 || 12;
    return {
      date: previewDate(month, seed, index + 20),
      time: `${String(hour12).padStart(2, "0")}:${String(minutes[previewInteger(seed, index + 30, 0, 3)]).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`,
      litres: previewInteger(seed, index + 40, 6, 14) * 500,
      amountPaise: BigInt(previewInteger(seed, index + 50, 900, 2600)) * 100n,
    };
  });
  const tankerAmountPaise = tankers.reduce((sum, tanker) => sum + tanker.amountPaise, 0n);
  const expenses = [
    { category: "Water Tankers", date: previewDate(month, seed, 70), amountPaise: tankerAmountPaise },
    { category: "Security Services", date: previewDate(month, seed, 71), amountPaise: BigInt(previewInteger(seed, 71, 6000, 18000)) * 100n },
    { category: "Common Electricity", date: previewDate(month, seed, 72), amountPaise: BigInt(previewInteger(seed, 72, 2000, 9000)) * 100n },
    { category: "Lift Service", date: previewDate(month, seed, 73), amountPaise: BigInt(previewInteger(seed, 73, 4000, 20000)) * 100n },
    { category: "Housekeeping", date: previewDate(month, seed, 74), amountPaise: BigInt(previewInteger(seed, 74, 1500, 7500)) * 100n },
  ];
  const totalExpenditurePaise = expenses.reduce((sum, expense) => sum + expense.amountPaise, 0n);

  return {
    tankers,
    expenses,
    tankerAmountPaise,
    totalLitres: tankers.reduce((sum, tanker) => sum + tanker.litres, 0),
    totalExpenditurePaise,
    openingBalancePaise: BigInt(previewInteger(seed, 90, 60000, 150000)) * 100n,
  };
}

function makeAccountsWorkbook(
  records: MaintenanceFlatRecord[],
  billingMonth: string,
  statement: FinancialSnapshot | null,
  previewOnly: boolean,
  previewSeed: number | null,
  templateOnly: boolean,
  icons: WorkbookIcons,
  t: (value: string) => string,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MY ABODE THE SIRIUS";
  workbook.created = new Date();
  const previewData = previewOnly
    ? createWorkbookPreviewData(previewSeed ?? 1, billingMonth)
    : null;

  const monthLabel = billingMonth
    ? new Date(`${billingMonth}-01T00:00:00.000Z`).toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).toUpperCase()
    : "";
  const accounts = workbook.addWorksheet("Monthly Accounts");
  accounts.columns = [8, 12, 24, 17, 19, 19].map(width => ({ width }));
  setTitle(
    accounts,
    6,
    `MONTHLY ACCOUNTS – ${monthLabel}`,
    previewOnly ? "20 Flats | 5 Floors | 4 Flats per Floor · RANDOMIZED DEMO DATA · NOT FOR ACCOUNTING"
      : templateOnly ? "20 Flats | 5 Floors | 4 Flats per Floor · BLANK TEMPLATE · NO RECORDS LOADED"
        : "20 Flats | 5 Floors | 4 Flats per Floor",
  );
  addWorkbookImage(workbook, accounts, icons.building);
  accounts.views = [{ state: "frozen", ySplit: 6, activeCell: "A7" }];

  styleSection(accounts, 5, `${monthLabel} – FLAT-WISE MAINTENANCE STATUS`, 6);
  const maintenanceHeadings = [
    "S.No.",
    "Flat No.",
    t("Resident Name"),
    t("Received Date"),
    `${t("Amount")} (₹)`,
    t("Payment Status"),
  ];
  accounts.addRow(maintenanceHeadings);
  styleTableHeader(accounts, 6, maintenanceHeadings.length);
  const receivedTotal = records.reduce((sum, record) => sum + record.receivedPaise, 0n);

  const maintenanceRows = records.length
    ? records.map(record => ({
      flat: record.flat,
      resident: record.resident ?? "",
      receivedDate: record.receivedDate,
      receivedPaise: record.receivedPaise,
      status: record.status,
    }))
    : apartmentFlats.map(flat => ({
      flat: flat.number,
      resident: "",
      receivedDate: null,
      receivedPaise: 0n,
      status: "not_billed" as const,
    }));

  maintenanceRows.forEach((record, index) => {
    const receivedDate = record.receivedDate
      ? new Date(record.receivedDate).toLocaleDateString("en-GB", { timeZone: "UTC" })
      : "—";
    const paymentStatus = records.length === 0 ? "No Record"
      : record.status === "not_billed" ? "Not billed"
        : record.status === "partial" ? "Partial"
          : record.status === "paid" ? "Paid" : "Pending";
    const row = accounts.addRow([
      index + 1,
      record.flat,
      record.resident,
      receivedDate,
      records.length === 0 ? "" : excelAmount(record.receivedPaise),
      t(paymentStatus),
    ]);
    row.eachCell(cell => {
      cell.border = { bottom: { style: "hair", color: { argb: "FFD9E0DC" } } };
      cell.alignment = { vertical: "middle" };
    });
    row.getCell(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: statusFill(record.status) } };
    row.getCell(6).font = { bold: true };
    if (records.length) row.getCell(5).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";
  });

  const maintenanceTotalRow = accounts.addRow([
    "Total Maintenance Received",
    "",
    "",
    "",
    templateOnly ? "" : excelAmount(receivedTotal),
    records.length === 0 ? "No records" : `${records.filter(record => record.status === "paid").length} of ${apartmentFlats.length} Paid`,
  ]);
  mergeCells(accounts, maintenanceTotalRow.number, 1, maintenanceTotalRow.number, 4);
  maintenanceTotalRow.height = 22;
  maintenanceTotalRow.eachCell({ includeEmpty: true }, cell => {
    cell.font = { bold: true, color: { argb: "FF17241D" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE9A3" } };
    cell.alignment = { vertical: "middle" };
    cell.border = { top: { style: "thin", color: { argb: "FFB6A15D" } } };
  });
  maintenanceTotalRow.getCell(5).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";

  const expenditureSectionRow = maintenanceTotalRow.number + 2;
  styleSection(accounts, expenditureSectionRow, `${monthLabel} – EXPENDITURE DETAILS`, 4);
  const expenditureHeaderRow = expenditureSectionRow + 1;
  const expenditureHeadings = ["S.No.", "Expense Name / Category", "Date", "Amount (₹)"];
  accounts.addRow(expenditureHeadings);
  styleTableHeader(accounts, expenditureHeaderRow, expenditureHeadings.length);
  const categories = previewData
    ? previewData.expenses
    : Object.entries(statement?.expenditure_categories ?? {}).map(([category, amount]) => ({
      category,
      date: "",
      amountPaise: BigInt(amount),
    }));
  if (categories.length) {
    categories.forEach(({ category, date, amountPaise }, index) => {
      const row = accounts.addRow([index + 1, t(category), date, excelAmount(amountPaise)]);
      row.getCell(4).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";
    });
  } else {
    mergeCells(accounts, expenditureHeaderRow + 1, 1, expenditureHeaderRow + 1, 4);
    accounts.getCell(expenditureHeaderRow + 1, 1).value = "No approved expenditure categories are available; sample entries were not exported.";
  }
  const expenditureTotalRow = accounts.addRow([
    "Total Expenditure",
    "",
    "",
    statement ? excelAmount(BigInt(statement.total_expenditure_paise))
      : previewData ? excelAmount(previewData.totalExpenditurePaise) : "Not available",
  ]);
  mergeCells(accounts, expenditureTotalRow.number, 1, expenditureTotalRow.number, 3);
  expenditureTotalRow.eachCell({ includeEmpty: true }, cell => {
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE9A3" } };
  });
  expenditureTotalRow.getCell(4).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";

  const summarySectionRow = expenditureTotalRow.number + 2;
  styleSection(accounts, summarySectionRow, "FINAL ACCOUNT SUMMARY", 6);
  const previousMonth = billingMonth
    ? new Date(`${billingMonth}-01T00:00:00.000Z`)
    : null;
  previousMonth?.setUTCMonth(previousMonth.getUTCMonth() - 1);
  const previousLabel = previousMonth?.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) ?? "";
  const summaryRows: [string, number | string][] = [
    [`Previous Month Balance (${previousLabel})`, statement ? excelAmount(BigInt(statement.opening_available_paise))
      : previewData ? excelAmount(previewData.openingBalancePaise) : "Not available"],
    [`${monthLabel} Maintenance Received`, templateOnly ? "No records"
      : statement ? excelAmount(BigInt(statement.maintenance_received_paise)) : excelAmount(receivedTotal)],
    [`${monthLabel} Expenditure`, statement ? excelAmount(BigInt(statement.total_expenditure_paise))
      : previewData ? excelAmount(previewData.totalExpenditurePaise) : "Not available"],
    [`Remaining Balance (as on ${monthLabel})`, statement ? excelAmount(BigInt(statement.closing_available_paise))
      : previewData ? excelAmount(previewData.openingBalancePaise + receivedTotal - previewData.totalExpenditurePaise) : "Not available"],
  ];
  summaryRows.forEach(([label, amount], index) => {
    const row = accounts.addRow([label, "", "", "", "", amount]);
    mergeCells(accounts, row.number, 1, row.number, 5);
    row.height = index === summaryRows.length - 1 ? 23 : 19;
    row.getCell(1).font = { bold: index === summaryRows.length - 1 };
    row.getCell(6).font = { bold: true, color: index === summaryRows.length - 1 ? { argb: "FFFFFFFF" } : { argb: "FF17241D" } };
    if (index === summaryRows.length - 1) {
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07523F" } };
      });
    } else if (index % 2 === 0) {
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F5F3" } };
      });
    }
    if (typeof amount === "number") row.getCell(6).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";
  });
  accounts.getCell(summarySectionRow + 1, 6).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";

  const tanker = workbook.addWorksheet("Water Tanker Details");
  tanker.columns = [18, 18, 18, 18, 18, 18].map(width => ({ width }));
  setTitle(
    tanker,
    6,
    `WATER TANKER DETAILS – ${monthLabel}`,
    previewOnly ? "RANDOMIZED DEMO TRANSACTIONS · NOT REAL DATA" : "Water tanker records and monthly total",
  );
  addWorkbookImage(workbook, tanker, icons.building);
  tanker.views = [{ state: "frozen", ySplit: 5, activeCell: "A6" }];
  const tankerHeaders = ["S.No.", "Date", "Time", "Litres (L)", "Amount (₹)"];
  tanker.addRow([]);
  tanker.addRow(tankerHeaders);
  styleTableHeader(tanker, 5, tankerHeaders.length);
  previewData?.tankers.forEach((tankerRecord, index) => {
    const row = tanker.addRow([
      index + 1,
      tankerRecord.date,
      tankerRecord.time,
      tankerRecord.litres,
      excelAmount(tankerRecord.amountPaise),
    ]);
    row.getCell(4).numFmt = "#,##0";
    row.getCell(5).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";
  });
  for (let rowIndex = previewData?.tankers.length ?? 0; rowIndex < 8; rowIndex += 1) tanker.addRow([]);
  const tankerTotal = tanker.addRow([
    "Total",
    "",
    "",
    previewData?.totalLitres ?? "Not connected",
    previewData ? excelAmount(previewData.tankerAmountPaise) : "Not connected",
  ]);
  if (previewData) {
    tankerTotal.getCell(4).numFmt = "#,##0";
    tankerTotal.getCell(5).numFmt = "₹#,##0.00;[Red]-₹#,##0.00";
  }
  mergeCells(tanker, tankerTotal.number, 1, tankerTotal.number, 3);
  tankerTotal.eachCell({ includeEmpty: true }, cell => {
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE9A3" } };
  });

  const summaryStartRow = tankerTotal.number + 1;
  const tankerSummary = [
    { label: "Total Tankers", value: previewData?.tankers.length ?? "Not connected", icon: icons.tanker, format: "#,##0" },
    { label: "Total Water", value: previewData?.totalLitres ?? "Not connected", icon: icons.water, format: '#,##0 "Litres"' },
    { label: "Total Amount", value: previewData ? excelAmount(previewData.tankerAmountPaise) : "Not connected", icon: icons.coins, format: "₹#,##0.00;[Red]-₹#,##0.00" },
  ];
  tanker.getRow(summaryStartRow).height = 38;
  tanker.getRow(summaryStartRow + 1).height = 21;
  tanker.getRow(summaryStartRow + 2).height = 28;
  tankerSummary.forEach((item, index) => {
    const startColumn = index * 2 + 1;
    const endColumn = startColumn + 1;
    for (const rowNumber of [summaryStartRow, summaryStartRow + 1, summaryStartRow + 2]) mergeCells(tanker, rowNumber, startColumn, rowNumber, endColumn);
    for (let rowNumber = summaryStartRow; rowNumber <= summaryStartRow + 2; rowNumber += 1) {
      for (let columnNumber = startColumn; columnNumber <= endColumn; columnNumber += 1) {
        const cell = tanker.getCell(rowNumber, columnNumber);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowNumber === summaryStartRow + 2 ? "FFF3F8F5" : "FFEAF5EE" } };
        cell.border = {
          top: { style: "thin", color: { argb: "FFB5D7C8" } },
          bottom: { style: "thin", color: { argb: "FFB5D7C8" } },
          left: { style: "thin", color: { argb: "FFB5D7C8" } },
          right: { style: "thin", color: { argb: "FFB5D7C8" } },
        };
      }
    }
    tanker.getCell(summaryStartRow + 1, startColumn).value = item.label;
    tanker.getCell(summaryStartRow + 1, startColumn).font = { bold: true, color: { argb: "FF17241D" }, size: 10 };
    tanker.getCell(summaryStartRow + 1, startColumn).alignment = { horizontal: "center", vertical: "middle" };
    tanker.getCell(summaryStartRow + 2, startColumn).value = item.value;
    tanker.getCell(summaryStartRow + 2, startColumn).font = { bold: true, color: { argb: "FF07523F" }, size: 15 };
    tanker.getCell(summaryStartRow + 2, startColumn).alignment = { horizontal: "center", vertical: "middle" };
    if (previewData) tanker.getCell(summaryStartRow + 2, startColumn).numFmt = item.format;
    const imageId = workbook.addImage({ base64: item.icon, extension: "png" });
    tanker.addImage(imageId, {
      tl: { col: startColumn - 1 + 0.3, row: summaryStartRow - 0.85 },
      ext: { width: 25, height: 25 },
    });
  });
  const noteRow = summaryStartRow + 6;
  mergeCells(tanker, noteRow, 1, noteRow, 6);
  tanker.getCell(noteRow, 1).value = previewData
    ? "RANDOMIZED DEMO ONLY: tanker expenditure is included in the monthly expenditure total. Do not use as real accounts."
    : "Authorized tanker records will appear here when connected. No sample transactions were added.";
  tanker.getCell(noteRow, 1).alignment = { wrapText: true, vertical: "middle" };
  tanker.getRow(noteRow).height = 28;

  return workbook;
}

async function triggerDownload(workbook: ExcelJS.Workbook, filename: string) {
  const bytes = await workbook.xlsx.writeBuffer();
  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export default function AdminReports({
  maintenanceRecords,
  billingMonth,
  onBillingMonthChange,
  maintenanceLoading,
  maintenanceError,
  financialSnapshot,
  financialLoading,
  financialError,
  previewSeed,
}: Props) {
  const { t } = useLanguage();
  const previewOnly = previewSeed !== null;
  const [notice, setNotice] = useState("");
  const [downloading, setDownloading] = useState(false);
  const templateOnly = !previewOnly && (maintenanceError !== null || maintenanceRecords.length === 0);
  const activeMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)
    ? billingMonth
    : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  const [selectedYear, selectedMonth] = activeMonth.split("-").map(Number);
  const currentYear = new Date().getFullYear();
  const firstYear = Math.min(currentYear - 5, selectedYear);
  const lastYear = Math.max(currentYear + 2, selectedYear);
  const reportYears = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index);
  const filename = `MY_ABODE_Accounts_${monthNames[selectedMonth - 1]}_${selectedYear}${previewOnly ? "_PREVIEW" : templateOnly ? "_TEMPLATE" : ""}.xlsx`;

  async function exportMonthlyAccounts() {
    if (maintenanceLoading) {
      setNotice(t("Maintenance records are still loading. Try again shortly."));
      return;
    }
    setDownloading(true);
    setNotice("");
    try {
      const icons = await createWorkbookIcons();
      const workbook = makeAccountsWorkbook(
        maintenanceError ? [] : maintenanceRecords,
        activeMonth,
        previewOnly || maintenanceError ? null : financialSnapshot,
        previewOnly,
        previewSeed,
        templateOnly,
        icons,
        t,
      );
      await triggerDownload(workbook, filename);
      setNotice(templateOnly
        ? t(maintenanceError
          ? "Downloaded a blank template. Maintenance records could not be loaded; this is not evidence that no payments exist."
          : "Downloaded a blank template because no maintenance records were returned for this period.")
        : t("Excel report downloaded."));
    } catch (error) {
      console.error("Monthly accounts Excel export failed.", error);
      setNotice(t("The Excel report could not be generated."));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className={styles.page}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>{t("ADMIN MODULE")}</p>
          <h1>{t("Reports & Excel Downloads")}</h1>
          <p>{t(previewOnly
            ? "Download a clearly marked workbook containing temporary randomized preview data, not real accounting records."
            : "Download available authorized records as Excel workbooks. Sample previews are never exported.")}</p>
        </div>
        <div className={styles.periodSelectors}>
          <label>
            <span>{t("Month")}</span>
            <select aria-label={t("Month")} value={selectedMonth} onChange={event => onBillingMonthChange(`${selectedYear}-${event.target.value.padStart(2, "0")}`)}>
              {monthNames.map((name, index) => <option value={index + 1} key={name}>{t(name)}</option>)}
            </select>
          </label>
          <label>
            <span>{t("Year")}</span>
            <select aria-label={t("Year")} value={selectedYear} onChange={event => onBillingMonthChange(`${event.target.value}-${String(selectedMonth).padStart(2, "0")}`)}>
              {reportYears.map(year => <option value={year} key={year}>{year}</option>)}
            </select>
          </label>
        </div>
      </header>

      <div className={styles.privacyNote}>
        <LockKeyhole size={17} />
        <p>{t("Maintenance exports can contain private resident and payment data. Keep downloaded files in authorized locations.")}</p>
      </div>

      {maintenanceError?.status === 401 && <p className={styles.error} role="alert">{t("Sign in to download protected maintenance reports.")}</p>}
      {maintenanceError && maintenanceError.status !== 401 && <p className={styles.error} role="alert">{t("Maintenance records are unavailable. A blank template can still be downloaded; it is not evidence that no payments exist.")}</p>}
      {financialError && <p className={styles.error} role="alert">{t("Approved financial statements could not be loaded.")}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}

      <section className={styles.downloadCard}>
        <h2>{t("Download Monthly Accounts")}</h2>
        <div className={styles.downloadDetails}>
          <button
            className={`${styles.icon} ${styles.iconAction}`}
            type="button"
            aria-label={t("Download Excel from spreadsheet icon")}
            title={t("Download Excel")}
            onClick={exportMonthlyAccounts}
          >
            <FileSpreadsheet size={23} />
          </button>
          <div>
            <strong>{t("Complete Monthly Accounts")}</strong>
            <p>{t(previewOnly ? "Randomized maintenance demo + workbook layout preview" : "Maintenance + Expenditure + Balance + Water Tankers")}</p>
            <small>{filename}</small>
          </div>
        </div>
        <button className={styles.downloadButton} type="button" onClick={exportMonthlyAccounts} disabled={maintenanceLoading || downloading}>
          <Download size={17} />{t("Download Excel")}
        </button>
        <p className={styles.downloadNote}>
          {previewOnly ? t("This download is a randomized demo workbook marked PREVIEW; it is not accounting data.")
            : maintenanceLoading ? t("Loading maintenance records…")
            : financialLoading ? t("Loading approved statements…")
              : maintenanceError ? t("Maintenance data is unavailable. The blank template does not indicate that payments are absent.")
                : templateOnly ? t("No maintenance records were returned. Download the 20-flat blank template to fill in.")
                  : financialError ? t("Approved financial statements could not be loaded.")
                    : t("Only authorized maintenance records and approved financial statements are included. Sample data is never exported.")}
        </p>
      </section>

      {previewOnly && <section className={styles.previewCard}>
        <div>
          <p className={styles.eyebrow}>{t("RANDOMIZED DEMO DATA")}</p>
          <h2>{t("Monthly maintenance workbook preview")}</h2>
          <p>{t("This temporary workbook preview can be downloaded, but its generated data must not be used as real accounts.")}</p>
        </div>
        <div className={styles.previewTableWrap}>
          <table className={styles.previewTable}>
            <thead><tr>{["Flat Number", "Resident Name", "Expected Amount", "Received Amount", "Received Date", "Status"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
            <tbody>{maintenanceRecords.map(record => <tr key={record.flat}>
              <td>{record.flat}</td><td>{record.resident ?? t("Demo resident")}</td>
              <td>{record.billed && record.expectedPaise !== null ? formatInr(record.expectedPaise) : "—"}</td>
              <td>{formatInr(record.receivedPaise)}</td><td>{record.receivedDate?.slice(0, 10) ?? "—"}</td>
              <td>{t(record.status === "not_billed" ? "Not billed" : record.status === "paid" ? "Paid" : record.status === "partial" ? "Partial" : "Unpaid")}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>}

      <section className={styles.unavailable}>
        <div className={styles.unavailableHeading}>
          <AlertCircle size={18} />
          <h2>{t("Other reports")}</h2>
        </div>
        <p>{t("Category-specific downloads remain disabled until authorized records are connected. Only a clearly marked randomized monthly preview workbook is available in demo mode.")}</p>
        <div className={styles.unavailableGrid}>
          {unavailableReports.map(report => (
            <button type="button" key={report} disabled>
              <FileSpreadsheet size={17} />{t(report)}<span>{t("Not connected")}</span>
            </button>
          ))}
        </div>
      </section>
    </section>
  );
}
