"use client";

import { useActionState } from "react";
import { FormError } from "@/components/auth/form-error";
import { FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { setupAdminAction } from "@/server/actions/admin";

export function AdminSetupForm({ requireToken }: { requireToken: boolean }) {
  const [state, action, pending] = useActionState(setupAdminAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormError message={state?.error} />
      {requireToken ? (
        <FormField id="setupToken" name="setupToken" label="Setup token" type="password" autoComplete="off" autoFocus />
      ) : null}
      <FormField id="username" name="username" label="Admin username" autoComplete="username" defaultValue={state?.username} autoFocus={!requireToken} />
      <FormField id="password" name="password" label="Password" type="password" autoComplete="new-password" minLength={12} aria-describedby="password-hint" />
      <p id="password-hint" className="-mt-2 text-xs text-muted-foreground">At least 12 characters.</p>
      <FormField id="confirm" name="confirm" label="Confirm password" type="password" autoComplete="new-password" />
      <Button type="submit" disabled={pending}>{pending ? "Creating account…" : "Create admin account"}</Button>
    </form>
  );
}
