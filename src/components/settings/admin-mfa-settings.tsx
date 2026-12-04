"use client";

import { Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/form-error";
import { FormField } from "@/components/auth/form-field";
import { copyText } from "@/components/pr-table/row-actions";
import { RecoveryCodes } from "@/components/settings/recovery-codes";
import { Button } from "@/components/ui/button";
import { confirmMfaAction, disableMfaAction, regenerateCodesAction, startMfaAction } from "@/server/actions/admin";
import type { MfaStatus } from "@/server/services/admin-account";

type Step = { kind: "idle" } | { kind: "scan"; secret: string; uri: string } | { kind: "codes"; codes: string[] };

export function AdminMfaSettings({ status }: { status: MfaStatus }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function run<T extends { ok: boolean }>(action: () => Promise<T | { ok: false; error: string }>, onOk: (result: T) => void) {
    setError(undefined);
    startTransition(async () => {
      const result = await action();
      if ("error" in result) setError(result.error);
      else onOk(result as T);
    });
  }
  const field = (form: HTMLFormElement, name: string) => String(new FormData(form).get(name) ?? "");

  if (step.kind === "codes") {
    return <RecoveryCodes codes={step.codes} onDone={() => { setStep({ kind: "idle" }); router.refresh(); }} />;
  }

  if (status.enabled) {
    return (
      <form
        className="flex max-w-sm flex-col gap-3"
        onSubmit={(e) => e.preventDefault()}
        aria-describedby="mfa-on"
      >
        <p id="mfa-on" className="text-sm">
          <span className="font-medium text-success">On.</span> {status.recoveryCodesLeft} of 10 recovery codes left.
          To change it, confirm your password and a current code.
        </p>
        <FormError message={error} />
        <FormField id="mfa-password" name="password" label="Current password" type="password" autoComplete="current-password" />
        <FormField id="mfa-code" name="code" label="Verification or recovery code" autoComplete="one-time-code" spellCheck={false} />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button" variant="outline" disabled={pending}
            onClick={(e) => {
              const form = e.currentTarget.form!;
              run(() => regenerateCodesAction(field(form, "password"), field(form, "code")), (r: { ok: true; recoveryCodes: string[] }) => {
                form.reset();
                setStep({ kind: "codes", codes: r.recoveryCodes });
              });
            }}
          >
            Get new recovery codes
          </Button>
          <Button
            type="button" variant="destructive" disabled={pending}
            onClick={(e) => {
              const form = e.currentTarget.form!;
              run(() => disableMfaAction(field(form, "password"), field(form, "code")), () => {
                form.reset();
                router.refresh();
              });
            }}
          >
            Turn off two-step verification
          </Button>
        </div>
      </form>
    );
  }

  if (!status.available) {
    return (
      <p className="max-w-prose text-sm text-muted-foreground">
        Two-step verification needs <code>ENCRYPTION_KEYS</code> on the server, which encrypts the authenticator secret.
        Generate a key with <code>openssl rand -base64 32</code>, set <code>ENCRYPTION_KEYS=k1:&lt;key&gt;</code> in
        <code> .env</code> and restart BranchOps.
      </p>
    );
  }

  if (step.kind === "scan") {
    return (
      <form
        className="flex max-w-md flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          run(() => confirmMfaAction(field(form, "code")), (r: { ok: true; recoveryCodes: string[] }) => setStep({ kind: "codes", codes: r.recoveryCodes }));
        }}
      >
        <p className="text-sm">
          Add BranchOps to your authenticator app (1Password, Google Authenticator, Aegis…) with this secret, or{" "}
          <a className="underline underline-offset-2" href={step.uri}>open it in the app</a> on this device.
        </p>
        <div className="flex items-center gap-2">
          <code className="rounded-md border bg-muted px-2 py-1 font-mono text-sm" aria-label="Authenticator secret">
            {step.secret.match(/.{1,4}/g)!.join(" ")}
          </code>
          <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => void copyText(step.secret, "secret")}>
            <Copy className="size-4" aria-hidden />Copy
          </Button>
        </div>
        <FormError message={error} />
        <FormField id="enrol-code" name="code" label="Code from the app" autoComplete="one-time-code" inputMode="numeric" autoFocus spellCheck={false} />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>{pending ? "Checking…" : "Turn on"}</Button>
          <Button type="button" variant="ghost" onClick={() => { setError(undefined); setStep({ kind: "idle" }); }}>Cancel</Button>
        </div>
      </form>
    );
  }

  return (
    <form
      className="flex max-w-sm flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        run(() => startMfaAction(field(form, "password")), (r: { ok: true; secret: string; uri: string }) =>
          setStep({ kind: "scan", secret: r.secret, uri: r.uri }));
      }}
    >
      <p className="text-sm text-muted-foreground">
        Off. With it on, logging in also needs a code from an authenticator app on your phone.
      </p>
      <FormError message={error} />
      <FormField id="enrol-password" name="password" label="Current password" type="password" autoComplete="current-password" />
      <Button type="submit" className="self-start" disabled={pending}>{pending ? "Checking…" : "Set up two-step verification"}</Button>
    </form>
  );
}
