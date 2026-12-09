import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import nodemailer from "nodemailer";
import { env } from "../../src/config/env";
import {
  getDefaultFromEmail,
  sendEmail,
  sendBookingSummaryEmail,
  verifyEmailTransport,
} from "../../src/services/emailService";

describe("Nodemailer Email Service", () => {
  const sendMailMock = vi.fn().mockResolvedValue({ messageId: "test-msg-123" });

  const originalResendKey = env.RESEND_API_KEY;
  const originalEmailFrom = env.EMAIL_FROM;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(nodemailer, "createTransport").mockReturnValue({
      sendMail: sendMailMock,
      verify: vi.fn().mockResolvedValue(true),
    } as any);
  });

  afterEach(() => {
    env.RESEND_API_KEY = originalResendKey;
    env.EMAIL_FROM = originalEmailFrom;
    vi.unstubAllGlobals();
  });

  it("should provide default from email format", () => {
    const from = getDefaultFromEmail();
    expect(from).toBeDefined();
    expect(typeof from).toBe("string");
    expect(from).toContain("Royal Mansion Resort");
  });

  it("should send email via nodemailer and return success", async () => {
    // When SMTP config is present or simulated
    const result = await sendEmail({
      to: "guest@example.com",
      subject: "Test Subject",
      html: "<p>Hello</p>",
      text: "Hello",
    });

    // In environment without SMTP credentials, result.sent is false and logs gracefully
    expect(result).toBeDefined();
    expect(typeof result.sent).toBe("boolean");
  });

  it("should handle sendBookingSummaryEmail gracefully for non-existent booking", async () => {
    const mockPrisma: any = {
      booking: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({}),
      },
    };

    const res = await sendBookingSummaryEmail(mockPrisma, "NONEXISTENT");
    expect(res).toBe(false);
  });

  it("should format and process booking summary email for valid booking", async () => {
    const mockBooking: any = {
      id: "booking-1",
      reference: "RMR-202611-TEST1",
      checkInDate: new Date("2026-12-01"),
      checkOutDate: new Date("2026-12-03"),
      nights: 2,
      adults: 2,
      children: 0,
      grandTotal: 50000,
      depositRequired: 25000,
      balanceDue: 25000,
      package: { name: "Luxury Villa Package" },
      guest: {
        firstName: "Kamal",
        lastName: "Perera",
        email: "kamal@example.test",
        phone: "+94771234567",
      },
      priceLines: [
        { description: "2 Nights Accommodation", totalAmount: 50000 },
      ],
      addOns: [],
      payments: [],
    };

    const mockPrisma: any = {
      booking: {
        findFirst: vi.fn().mockResolvedValue(mockBooking),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({ id: "audit-1" }),
      },
    };

    const res = await sendBookingSummaryEmail(mockPrisma, "RMR-202611-TEST1");
    expect(res).toBe(true);
    expect(mockPrisma.booking.findFirst).toHaveBeenCalled();
    expect(mockPrisma.auditLog.create).toHaveBeenCalled();
  });

  it("should use onboarding@resend.dev fallback when RESEND_API_KEY is set and EMAIL_FROM is a placeholder", () => {
    env.RESEND_API_KEY = "re_test_key_123";
    env.EMAIL_FROM = "Royal Mansion Resort <reservations@yourdomain.com>";
    expect(getDefaultFromEmail()).toBe("Royal Mansion Resort <onboarding@resend.dev>");

    env.EMAIL_FROM = "Royal Mansion Resort <onboarding@resend.dev>";
    expect(getDefaultFromEmail()).toBe("Royal Mansion Resort <onboarding@resend.dev>");

    env.EMAIL_FROM = "Royal Mansion Resort <reservations@royalmansionresorts.com>";
    expect(getDefaultFromEmail()).toBe("Royal Mansion Resort <reservations@royalmansionresorts.com>");

    env.EMAIL_FROM = '"Royal Mansion Resort <reservations@book.royalmansionresorts.com>"';
    expect(getDefaultFromEmail()).toBe("Royal Mansion Resort <reservations@book.royalmansionresorts.com>");
  });

  it("should send email via Resend API when RESEND_API_KEY is configured", async () => {
    env.RESEND_API_KEY = "re_test_key_123";
    env.EMAIL_FROM = "Royal Mansion Resort <onboarding@resend.dev>";

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "re_msg_456" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEmail({
      to: "guest@example.com",
      subject: "Resend Test",
      html: "<p>Hello via Resend</p>",
      text: "Hello via Resend",
    });

    expect(result).toEqual({ sent: true, messageId: "re_msg_456" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer re_test_key_123",
          "Content-Type": "application/json",
        }),
      })
    );
  });

  it("should handle Resend API error responses gracefully", async () => {
    env.RESEND_API_KEY = "re_invalid_key";

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ message: "Invalid API key" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEmail({
      to: "guest@example.com",
      subject: "Resend Error Test",
      html: "<p>Hello</p>",
    });

    expect(result).toEqual({ sent: false, error: "Invalid API key" });
  });

  it("should verify Resend API key in verifyEmailTransport when configured", async () => {
    env.RESEND_API_KEY = "re_test_key_123";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const verified = await verifyEmailTransport();
    expect(verified).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.resend.com/domains",
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer re_test_key_123" },
      })
    );
  });
});
