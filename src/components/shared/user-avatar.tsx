import { Bot } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { Developer } from "@/types/pr";

function initials(name: string) {
  return name
    .replace(/\[bot\]$/, "")
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function UserAvatar({ user, className = "size-5" }: { user: Pick<Developer, "login" | "name" | "avatarUrl" | "isBot">; className?: string }) {
  return (
    <Avatar className={className}>
      {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
      <AvatarFallback className="text-[0.6rem] font-medium">
        {user.isBot ? <Bot className="size-3" aria-hidden /> : initials(user.name ?? user.login)}
      </AvatarFallback>
    </Avatar>
  );
}
