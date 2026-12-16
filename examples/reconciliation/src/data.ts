// Fictional incoming bank transfers and independently supplied receivables. Amounts in cents.
export interface RecordFields {
  party: string;
  amount: number;
  reference: string;
}

export const invoices: RecordFields[] = [
  { party: "Atlas Supply North", amount: 482000, reference: "INV-1048" },
  { party: "Keystone Freight", amount: 176050, reference: "INV-1051" },
  { party: "Cedar Studio", amount: 96500, reference: "INV-1056" },
  { party: "Atlas Supply South", amount: 482000, reference: "INV-1049" },
];

export interface Payment extends RecordFields {
  id: string;
  day: number;
}
function transfer(
  id: string,
  day: number,
  party: string,
  reference: string,
  amount: number,
): Payment {
  return { id, day, party, reference, amount };
}

export const payments = [
  transfer("TR-8701", 12, "Atlas Supply South", "INV-1049", 482000),
  transfer("TR-8702", 12, "Cedar Studio", "INV-1056", 96500),
  transfer("TR-8703", 12, "Atlas Supply North", "INV-1048", 482000),
  transfer("TR-8704", 12, "Keystone Freight", "", 176050),
  transfer("TR-8705", 12, "Westbrook International Settlement Services", "INV-1032", 1294500),
  transfer("TR-8706", 11, "Atlas Supply North", "INV-1038", 482000),
  transfer("TR-8707", 11, "Morrow Print", "INV-1042", 337500),
  transfer("TR-8708", 11, "Keystone Freight", "INV-1027", 176050),
  transfer("TR-8709", 11, "Juniper Textiles", "INV-1039", 225000),
  transfer("TR-8710", 11, "Stone & Finch", "INV-1031", 801025),
  transfer("TR-8711", 10, "Linden Works", "INV-1026", 319000),
  transfer("TR-8712", 10, "Cedar Studio", "INV-1024", 96000),
];
const usd = new Intl.NumberFormat("en-US", { currency: "USD", style: "currency" });
export const money = (cents: number) => usd.format(cents / 100);
export function discrepancies(invoice: RecordFields, payment: Payment) {
  return [
    invoice.party !== payment.party && "Payer differs",
    invoice.amount !== payment.amount && "Amount differs",
    invoice.reference !== payment.reference &&
      (payment.reference ? "Reference differs" : "Missing bank reference"),
  ].filter(Boolean);
}
