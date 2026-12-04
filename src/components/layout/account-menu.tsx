"use client";

import { FolderGit2, Lock, LogIn, LogOut, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { adminLogoutAction } from "@/server/actions/admin";
import { exitDemo, signInWithGitHub, signOutAction } from "@/server/actions/session";
import type { DataSourceMode, Viewer } from "@/types/pr";

export function AccountMenu({ viewer, mode, canLeaveDemo }: { viewer: Viewer; mode: DataSourceMode; canLeaveDemo: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Account menu for ${viewer.login}`}>
          <UserAvatar user={{ ...viewer, isBot: false }} className="size-6" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate">
          {viewer.login}
          {mode === "demo" ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">Simulated</span> : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings/accounts"><Users aria-hidden />Accounts</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings/repositories"><FolderGit2 aria-hidden />Repositories</Link>
        </DropdownMenuItem>
        {mode === "github" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void signOutAction()}><LogOut aria-hidden />Sign out of GitHub</DropdownMenuItem>
          </>
        ) : canLeaveDemo ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void signInWithGitHub()}><LogIn aria-hidden />Sign in with GitHub</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void exitDemo()}><LogOut aria-hidden />Exit demo</DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings/admin"><ShieldCheck aria-hidden />Admin account</Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void adminLogoutAction()}><Lock aria-hidden />Log out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
