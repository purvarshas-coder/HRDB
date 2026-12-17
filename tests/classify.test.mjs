// Run with: npm test   (Node 22+ reads the TypeScript source directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyEmail, portalSource } from "../src/lib/outlook/classify.ts";

const MAILBOX = "careers@nura-example.in";
const pdf = (name, size = 120_000) => ({ name, size, contentType: "application/pdf", isInline: false });
const mail = (o) => ({ mailbox: MAILBOX, fromAddress: "priya.r@gmail.com", fromName: "Priya R", subject: "", body: "", headers: [], attachments: [], ...o });
const d = (o) => classifyEmail(mail(o));

const KEEP = [
  ["resume attached, plain subject", { subject: "Sales Executive", body: "Dear Sir, please find my resume attached.", attachments: [pdf("Priya_Resume.pdf")] }],
  ["application with reference code", { subject: "Application for J-7KQ4M", body: "Hello", attachments: [pdf("Priya R.pdf")] }],
  ["CV docx", { subject: "Job", attachments: [{ name: "CV-Arun.docx", size: 40_000, isInline: false }] }],
  ["applying for role, generic pdf", { subject: "Applying for Accounts Executive post", body: "I have 3 years experience in Tally.", attachments: [pdf("document.pdf")] }],
  ["names a vacancy, generic pdf", { subject: "Hi", body: "Sending details", namesVacancy: true, attachments: [pdf("scan001.pdf")] }],
  ["apply email with no resume", { subject: "Job application - Service Engineer", body: "I want to apply. Will send CV tomorrow." }],
  ["reply with resume", { subject: "RE: Your application", body: "Attached is my updated CV", attachments: [pdf("updated_cv.pdf")] }],
  ["colleague forwards a resume", { fromAddress: "ravi@nura-example.in", subject: "FW: CV for the sales role", attachments: [pdf("Karthik_CV.pdf")] }],
  ["Indeed application email with resume", { fromAddress: "noreply@indeedemail.com", subject: "New application: Sales Executive - Chennai", attachments: [pdf("Resume - Meena S.pdf")] }],
  ["LinkedIn Jobs application email with resume", { fromAddress: "jobs-listings@linkedin.com", subject: "New application: Field Technician from Vignesh", attachments: [pdf("Vignesh_Resume.pdf")] }],
];

const SKIP = [
  ["newsletter by header", { fromAddress: "news@zoho.com", subject: "What's new in December", headers: [{ name: "List-Unsubscribe", value: "<mailto:x>" }] }],
  ["newsletter by subject", { fromAddress: "editor@hrweekly.in", subject: "HR Weekly newsletter #42" }],
  ["invoice with pdf", { fromAddress: "accounts@vendor.co.in", subject: "Tax invoice INV-2231", attachments: [pdf("INV-2231.pdf")] }],
  ["quotation pdf from a person", { fromAddress: "suresh@vendor.co.in", subject: "Quote for chargers", body: "Please find attached", attachments: [pdf("Quotation_Dec.pdf")] }],
  ["meeting accepted", { fromAddress: "boss@gmail.com", subject: "Accepted: Interview panel sync" }],
  ["out of office", { subject: "Automatic reply: Interview schedule" }],
  ["bounce", { fromAddress: "MAILER-DAEMON@outlook.com", subject: "Undeliverable: Interview invite" }],
  ["reply without resume", { subject: "Re: Interview on Monday", body: "Sure, I will be there at 11." }],
  ["internal mail", { fromAddress: "ravi@nura-example.in", subject: "Lunch order", body: "Biryani?" }],
  ["LinkedIn notification", { fromAddress: "messages-noreply@linkedin.com", subject: "You appeared in 12 searches this week" }],
  ["Naukri alert without resume", { fromAddress: "info@naukri.com", subject: "5 new applies for Sales Executive" }],
  ["OTP", { fromAddress: "alerts@hdfcbank.net", subject: "Your OTP is 448812" }],
  ["noreply notification", { fromAddress: "no-reply@accounts.google.com", subject: "Security alert" }],
  ["auto-submitted", { fromAddress: "tracker@courier.in", subject: "Shipment update", headers: [{ name: "Auto-Submitted", value: "auto-generated" }] }],
  ["plain personal email", { subject: "Catch up?", body: "Are you free this weekend?" }],
  ["sent from the mailbox itself", { fromAddress: MAILBOX, subject: "Application received", attachments: [pdf("resume.pdf")] }],
  ["shared document notification", { fromAddress: "drive-shares-dm-noreply@google.com", subject: "Anita shared a document with you" }],
  ["signature image only", { subject: "Hello", body: "Thanks", attachments: [{ name: "image001.png", size: 8_000, isInline: false }] }],
];

for (const [name, o] of KEEP) test(`keeps: ${name}`, () => assert.equal(d(o).decision, "application", d(o).reason));
for (const [name, o] of SKIP) test(`skips: ${name}`, () => assert.equal(d(o).decision, "skip", d(o).reason));

test("unsure: unnamed pdf with no application wording", () => {
  assert.equal(d({ subject: "Hi", body: "Please check", attachments: [pdf("Document1.pdf")] }).decision, "unsure");
});
test("unsure: body mentions applying, nothing attached", () => {
  assert.equal(d({ subject: "Hello", body: "I saw your post on LinkedIn and would like to apply." }).decision, "unsure");
});
test("portal applications are not attributed to the sender", () => {
  const v = d(KEEP.find(([n]) => n.startsWith("Indeed"))[1]);
  assert.equal(v.source, "job_portal");
  assert.equal(v.senderIsApplicant, false);
  const li = d(KEEP.find(([n]) => n.startsWith("LinkedIn"))[1]);
  assert.equal(li.source, "linkedin");
});
test("portalSource", () => {
  assert.equal(portalSource("jobs@naukri.com"), "job_portal");
  assert.equal(portalSource("x@mail.linkedin.com"), "linkedin");
  assert.equal(portalSource("priya@gmail.com"), null);
});
