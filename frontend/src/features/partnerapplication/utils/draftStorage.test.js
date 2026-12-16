import { describe, it, expect, beforeEach } from "vitest";
import {
  PARTNER_DRAFT_STORAGE_KEY,
  clearLocalDraft,
  hasMeaningfulDraftData,
  loadLocalDraft,
  sanitizeDraftPayloadForBackend,
  saveLocalDraft,
} from "./draftStorage";

describe("draftStorage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("saves, loads, and clears partner draft in localStorage", () => {
    expect(loadLocalDraft()).toBeNull();

    const ok = saveLocalDraft({
      step: 2,
      maxReachedStep: 3,
      verificationToken: "tok-123",
      form: { email: "partner@example.com", businessName: "ABC Travel" },
      fileNames: { operationLicenseUrl: "license.pdf" },
    });
    expect(ok).toBe(true);

    const loaded = loadLocalDraft();
    expect(loaded).not.toBeNull();
    expect(loaded.step).toBe(2);
    expect(loaded.maxReachedStep).toBe(3);
    expect(loaded.verificationToken).toBe("tok-123");
    expect(loaded.form.businessName).toBe("ABC Travel");
    expect(loaded.fileNames.operationLicenseUrl).toBe("license.pdf");

    clearLocalDraft();
    expect(loadLocalDraft()).toBeNull();
  });

  it("returns null gracefully when stored JSON is corrupted", () => {
    window.localStorage.setItem(PARTNER_DRAFT_STORAGE_KEY, "{not-valid-json");
    expect(loadLocalDraft()).toBeNull();
  });

  it("detects meaningful draft data accurately", () => {
    expect(hasMeaningfulDraftData({}, "")).toBe(false);
    expect(
      hasMeaningfulDraftData({ email: "   ", confirmedAuthority: false }, "")
    ).toBe(false);
    expect(hasMeaningfulDraftData({ email: "a@b.com" }, "")).toBe(true);
    expect(hasMeaningfulDraftData({ confirmedAuthority: true }, "")).toBe(true);
    expect(hasMeaningfulDraftData({}, "tok-1")).toBe(true);
  });

  it("sanitizes partial pattern-constrained fields before sending backend draft", () => {
    const cleaned = sanitizeDraftPayloadForBackend({
      email: "partner@example.com",
      phone: "0901", // invalid partial
      taxCode: "01012", // invalid partial
      bankAccountNumber: "12", // invalid partial
      businessName: "ABC",
    });

    expect(cleaned.phone).toBe("");
    expect(cleaned.taxCode).toBe("");
    expect(cleaned.bankAccountNumber).toBe("");
    expect(cleaned.businessName).toBe("ABC");

    const valid = sanitizeDraftPayloadForBackend({
      phone: "0901234567",
      taxCode: "0101234567",
      bankAccountNumber: "0123456789",
    });
    expect(valid.phone).toBe("0901234567");
    expect(valid.taxCode).toBe("0101234567");
    expect(valid.bankAccountNumber).toBe("0123456789");
  });
});
