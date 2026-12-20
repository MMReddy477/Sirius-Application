export const maxMoneyPaise = 9223372036854775807n;

/** Accept plain rupees and correctly grouped Indian or international amounts. */
export function parseMoney(value: string): bigint | null {
  const text = value.trim();
  if (text.length > 32 || !/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replaceAll(",", "").split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return amount <= maxMoneyPaise ? amount : null;
}

export function calculateTankerTotal(rate: string, count: string): bigint | null {
  const amount = parseMoney(rate);
  if (amount === null || amount <= 0n || !/^[1-9]\d{0,4}$/.test(count) || Number(count) > 10000) return null;
  const total = amount * BigInt(count);
  return total <= maxMoneyPaise ? total : null;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function controlError(control: Control): string | null {
  if (control.disabled || !control.willValidate) return null;
  const validity = control.validity;
  if (validity.badInput) return "Enter a valid number.";
  if (validity.valueMissing || control.required && !control.value.trim()) return "This field is required.";
  if (control instanceof HTMLInputElement && control.type === "email" && control.value &&
    (validity.typeMismatch || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(control.value.trim()))) return "Enter a valid email address.";
  if (control instanceof HTMLInputElement && control.type === "file" && control.files?.length) {
    if (control.files.length > 5) return "Choose up to 5 files.";
    const accepted = control.accept.split(",").map(value => value.trim()).filter(Boolean);
    for (const file of control.files) {
      if (file.size > 10 * 1024 * 1024) return "Each file must be 10 MB or smaller.";
      if (accepted.length && !accepted.some(type => type.startsWith(".") ? file.name.toLowerCase().endsWith(type.toLowerCase()) : type.endsWith("/*") ? file.type.startsWith(type.slice(0, -1)) : file.type === type)) return "Choose a supported file type.";
    }
  }
  if (validity.rangeUnderflow) return "The value is below the allowed minimum.";
  if (validity.rangeOverflow) return "The value exceeds the allowed maximum.";
  if (validity.stepMismatch) return control instanceof HTMLInputElement && control.step === "1" ? "Enter a whole number." : "Use up to two decimal places.";
  if (validity.tooLong) return "Shorten this value to the allowed length.";
  if (validity.tooShort) return "This value is too short.";
  if ((control.inputMode === "decimal" || control instanceof HTMLInputElement && control.step === "0.01") && control.value.trim() && parseMoney(control.value) === null) return "Enter a valid amount using up to two decimal places.";
  if (!validity.valid) return "Check this value and try again.";
  return null;
}
