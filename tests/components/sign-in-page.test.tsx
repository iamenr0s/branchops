import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SignInPage from "@/app/(auth)/sign-in/page";

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

const state = vi.hoisted(() => ({
  session: null as object | null,
  pendingMfa: false,
  adminExists: true,
  tokenRequired: false,
  demoOnly: false,
  mode: "demo" as "demo" | "github",
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("@/lib/env", () => ({ isDemoOnly: () => state.demoOnly }));
vi.mock("@/server/context", () => ({ getRequestContext: async () => ({ mode: state.mode }) }));
vi.mock("@/server/services/admin-auth", () => ({
  getAdminSession: async () => state.session,
  hasPendingMfa: async () => state.pendingMfa,
  adminExists: async () => state.adminExists,
  setupTokenRequired: () => state.tokenRequired,
}));
vi.mock("@/server/actions/admin", () => ({
  adminLoginAction: vi.fn(), setupAdminAction: vi.fn(), mfaLoginAction: vi.fn(), cancelMfaLoginAction: vi.fn(), adminLogoutAction: vi.fn(),
}));
vi.mock("@/server/actions/session", () => ({ signInWithGitHub: vi.fn(), startDemo: vi.fn() }));

beforeEach(() => {
  Object.assign(state, { session: null, pendingMfa: false, adminExists: true, tokenRequired: false, demoOnly: false, mode: "demo" });
});

const page = async (error?: string) => render(await SignInPage({ searchParams: Promise.resolve(error ? { error } : {}) }));
const redirectOf = () => SignInPage({ searchParams: Promise.resolve({}) }).then(() => null, (e: unknown) => (e instanceof Redirect ? e.url : e));

describe("admin step", () => {
  it("creates the first admin on first run, asking for the setup token only when one is set", async () => {
    state.adminExists = false;
    await page();
    expect(screen.getByText("Create the admin account that protects this BranchOps instance.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create admin account" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Setup token")).not.toBeInTheDocument();

    state.tokenRequired = true;
    await page();
    expect(screen.getByLabelText("Setup token")).toBeInTheDocument();
  });

  it("asks for the password once an admin exists", async () => {
    await page();
    expect(screen.getByText("Log in to this BranchOps instance.")).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue with GitHub" })).not.toBeInTheDocument();
  });

  it("asks for the authenticator code while a two-step login is pending", async () => {
    state.pendingMfa = true;
    await page();
    expect(screen.getByLabelText("Verification code")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to password" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
  });
});

describe("GitHub or demo step", () => {
  beforeEach(() => {
    state.session = { id: "admin1" };
  });

  it("offers GitHub, the demo and logging out", async () => {
    await page();
    expect(screen.getByRole("button", { name: "Continue with GitHub" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explore the demo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["AccessDenied", "GitHub sign-in was cancelled or denied."],
    ["OAuthAccountNotLinked", "That GitHub account is already connected to a different user."],
    ["Something", "Sign-in failed. Please try again."],
  ])("explains the %s sign-in error", async (error, message) => {
    await page(error);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });

  it.each([
    ["in demo-only deployments", { demoOnly: true }],
    ["when already signed in to GitHub", { mode: "github" as const }],
  ])("goes straight to the dashboard %s", async (_why, overrides) => {
    Object.assign(state, overrides);
    expect(await redirectOf()).toBe("/");
  });
});
