"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/auth/form-error";
import { FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { changePasswordAction } from "@/server/actions/admin";

export function AdminPasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      form.current?.reset();
      toast.success("Password changed. Other sessions were logged out.");
    }
  }, [state]);
  return (
    <form ref={form} action={action} className="flex max-w-sm flex-col gap-3">
      <FormError message={state && !state.ok ? state.error : undefined} />
      <FormField id="currentPassword" name="currentPassword" label="Current password" type="password" autoComplete="current-password" />
      <FormField id="new-password" name="password" label="New password" type="password" autoComplete="new-password" minLength={12} aria-describedby="new-password-hint" />
      <p id="new-password-hint" className="-mt-2 text-xs text-muted-foreground">At least 12 characters.</p>
      <FormField id="confirm" name="confirm" label="Confirm new password" type="password" autoComplete="new-password" />
      <Button type="submit" className="self-start" disabled={pending}>{pending ? "Changing…" : "Change password"}</Button>
    </form>
  );
}
