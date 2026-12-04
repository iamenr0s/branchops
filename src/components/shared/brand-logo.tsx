import Image from "next/image";

/** The BranchOps logo (public/logo.png, 128 px square). Decorative: the product name is always next to it or in sr-only text. */
export function BrandLogo({ className }: { className?: string }) {
  // Already a small, square, pre-sized asset: no need for the image optimiser.
  return <Image src="/logo.png" alt="" width={128} height={128} unoptimized priority className={className} />;
}
