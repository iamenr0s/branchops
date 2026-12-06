import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";

export function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

/** The providers the app's layout supplies: TanStack Query (no retries, so failures surface at once) and tooltips. */
export function Providers({ client, children }: { client: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}

/** Renders inside fresh app providers and returns a user-event session. */
export function renderWithClient(ui: ReactElement, options?: RenderOptions) {
  const queryClient = newQueryClient();
  const result = render(<Providers client={queryClient}>{ui}</Providers>, options);
  return { ...result, queryClient, user: userEvent.setup() };
}
