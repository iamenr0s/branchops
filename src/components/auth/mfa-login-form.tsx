"use client";

import { useActionState } from "react";
import { FormError } from "@/components/auth/form-error";
import { FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { cancelMfaLoginAction, mfaLoginAction } from "@/server/actions/admin";

export function MfaLoginForm() {
  const [state, action, pending] = useActionState(mfaLoginAction, null);
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-col gap-4">
        <FormError message={state?.error} />
        <FormField
          id="code" name="code" label="Verification code" autoComplete="one-time-code" autoFocus spellCheck={false}
          aria-describedby="code-hint"
        />
        <p id="code-hint" className="-mt-2 text-xs text-muted-foreground">
          The 6-digit code from your authenticator app, or one of your recovery codes.
        </p>
        <Button type="submit" disabled={pending}>{pending ? "Verifying…" : "Verify"}</Button>
      </form>
      <form action={cancelMfaLoginAction}>
        <Button type="submit" variant="ghost" size="sm" className="w-full text-muted-foreground">Back to password</Button>
      </form>
    </div>
  );
}
