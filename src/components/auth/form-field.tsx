import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function FormField({ label, ...input }: { label: string } & React.ComponentProps<typeof Input> & { id: string; name: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={input.id}>{label}</Label>
      <Input required {...input} />
    </div>
  );
}
