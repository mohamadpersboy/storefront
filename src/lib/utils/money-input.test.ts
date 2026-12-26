import { describe, expect, it } from "vitest";
import { applyMoneyEdit, formatMoneyInput } from "./money-input";
import { digitsOnly } from "./format";

/** «|» جای مکان‌نما است. */
function edit(previous: string, marked: string, inputType = "insertText") {
  const result = applyMoneyEdit({
    previous,
    text: marked.replace("|", ""),
    caret: marked.indexOf("|"),
    inputType,
  });
  const shown = formatMoneyInput(result.digits);
  return [result.digits, `${shown.slice(0, result.caret)}|${shown.slice(result.caret)}`];
}

describe("formatMoneyInput", () => {
  it.each([
    ["", ""],
    ["0", "۰"],
    ["999", "۹۹۹"],
    ["1000", "۱٬۰۰۰"],
    ["12500000", "۱۲٬۵۰۰٬۰۰۰"],
    ["1500.5", "۱٬۵۰۰٫۵"],
  ])("%s", (value, expected) => {
    expect(formatMoneyInput(value)).toBe(expected);
  });

  it("never changes the number itself", () => {
    expect(digitsOnly(formatMoneyInput("987654321"))).toBe("987654321");
  });
});

describe("applyMoneyEdit", () => {
  it("groups while typing at the end", () => {
    expect(edit("150", "۱۵۰0|")).toEqual(["1500", "۱٬۵۰۰|"]);
  });

  it("accepts Persian digits and a pasted amount with separators", () => {
    expect(edit("", "۲۵۰۰|")).toEqual(["2500", "۲٬۵۰۰|"]);
    expect(edit("", "1,250,000 تومان|", "insertFromPaste")).toEqual(["1250000", "۱٬۲۵۰٬۰۰۰|"]);
  });

  it("keeps the caret in place when editing the middle", () => {
    expect(edit("1500000", "۱٬۵7|۰۰٬۰۰۰")).toEqual(["15700000", "۱۵٬۷|۰۰٬۰۰۰"]);
  });

  it("deletes the neighbouring digit when only the separator was deleted", () => {
    expect(edit("1500", "۱|۵۰۰", "deleteContentBackward")).toEqual(["500", "|۵۰۰"]);
    expect(edit("1500", "۱|۵۰۰", "deleteContentForward")).toEqual(["100", "۱|۰۰"]);
  });

  it("keeps leading zeros while a first digit is being replaced", () => {
    expect(edit("1050000", "|٬۰۵۰٬۰۰۰", "deleteContentBackward")[0]).toBe("050000");
    expect(edit("050000", "2|۰۵۰٬۰۰۰")[0]).toBe("2050000");
  });

  it("replaces a lone zero", () => {
    expect(edit("0", "۰5|")).toEqual(["5", "۵|"]);
  });

  it("ignores letters, and digits past the exact range", () => {
    expect(edit("1500", "۱٬۵a|۰۰")).toEqual(["1500", "۱٬۵|۰۰"]);
    expect(edit("9".repeat(15), `${formatMoneyInput("9".repeat(15))}9|`)[0]).toBe("9".repeat(15));
  });

  it("drops an old fraction instead of gluing it to the amount", () => {
    expect(edit("1500.5", "۱٬۵۰۰٫|", "deleteContentBackward")[0]).toBe("1500");
    expect(edit("1500.5", "2|۱٬۵۰۰٫۵")[0]).toBe("21500");
  });
});
