import "@/styles.css";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";

function RootDocument() {
  return (
    <html lang="id">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#f3f0e8" />
        <HeadContent />
      </head>
      <body>
        <AuthProvider>
          <PreviewHostBridge />
          <Outlet />
          <Toaster position="top-right" richColors />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { title: "Nilai Kelas" },
      { name: "description", content: "Pengelolaan nilai dan peringkat siswa per kelas." },
    ],
  }),
  component: RootDocument,
});
