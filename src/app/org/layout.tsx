import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";

async function OrgAuthGuard({ children }: { children: React.ReactNode }) {
  const session = await getCurrentUser();
  if (!session) {
    redirect("/login");
  }
  return <>{children}</>;
}

export default function OrgLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-12 text-center text-sm text-zinc-400">
          Verificando acesso ao ambiente de Organização...
        </div>
      }
    >
      <OrgAuthGuard>{children}</OrgAuthGuard>
    </Suspense>
  );
}