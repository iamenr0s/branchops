export function FormError({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-failure/40 bg-failure/10 px-3 py-2 text-sm">
      {message}
    </p>
  );
}
