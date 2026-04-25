import { Link } from "wouter";
import { Leaf } from "lucide-react";

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground selection:bg-primary selection:text-primary-foreground">
      <header className="border-b border-border/50 sticky top-0 z-50 bg-background/80 backdrop-blur-md">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 group transition-colors">
            <div className="bg-primary text-primary-foreground p-2 rounded-xl group-hover:bg-primary-foreground group-hover:text-primary transition-colors">
              <Leaf className="w-5 h-5" />
            </div>
            <span className="font-bold text-xl tracking-tight">QuickShare</span>
          </Link>
        </div>
      </header>
      <main className="flex-1 flex flex-col">
        {children}
      </main>
      <footer className="border-t border-border/50 bg-background/60 backdrop-blur-sm">
        <div className="container mx-auto px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-sm text-muted-foreground">
          <p>
            Developed by{" "}
            <a
              href="https://www.linkedin.com/in/anugraha-l-k-56625525a/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-primary hover:underline underline-offset-4"
            >
              Anugraha L K
            </a>
            .
          </p>
          <p>&copy; {new Date().getFullYear()} QuickShare. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
