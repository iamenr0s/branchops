"use client";

import { useActionState } from "react";
import { FormError } from "@/components/auth/form-error";
import { FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { adminLoginAction } from "@/server/actions/admin";

export function AdminLoginForm() {
  const [state, action, pending] = useActionState(adminLoginAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormError message={state?.error} />
      <FormField id="username" name="username" label="Username" autoComplete="username" defaultValue={state?.username} autoFocus />
      <FormField id="password" name="password" label="Password" type="password" autoComplete="current-password" />
      <Button type="submit" disabled={pending}>{pending ? "Logging in…" : "Log in"}</Button>
    </form>
  );
}
