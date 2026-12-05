import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SupermarketLogoIcon } from "@/components/ui/icons";

export default function NotFound() {
  return (
    <div className="flex min-h-[70dvh] items-center justify-center px-4 py-16">
      <div className="flex max-w-md flex-col items-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-white shadow-card">
          <SupermarketLogoIcon className="h-7 w-7" />
        </div>

        <p className="mt-6 font-display text-5xl font-semibold tracking-tight text-foreground">
          404
        </p>
        <h1 className="mt-2 font-display text-xl font-semibold text-foreground">
          Page not found
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          The page you are looking for does not exist or may have moved.
        </p>

        <Link href="/" className="mt-6">
          <Button>Home</Button>
        </Link>
      </div>
    </div>
  );
}
