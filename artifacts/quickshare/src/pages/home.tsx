import { useGetShareStats, getGetShareStatsQueryKey } from "@workspace/api-client-react";
import { Link } from "wouter";
import { UploadCloud, DownloadCloud, Activity, Zap, FileBox } from "lucide-react";

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export function Home() {
  const { data: stats } = useGetShareStats({
    query: {
      queryKey: getGetShareStatsQueryKey(),
      refetchInterval: 10000,
    },
  });

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 lg:p-8 relative overflow-hidden">
      {/* Decorative background elements */}
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-primary/5 blur-[100px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/20 blur-[100px] pointer-events-none" />

      <div className="max-w-4xl w-full flex flex-col items-center text-center space-y-12 z-10">
        
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-muted/50 text-muted-foreground font-medium text-sm border border-border/50">
            <Zap className="w-4 h-4 text-primary" />
            <span>Fast, secure, temporary sharing</span>
          </div>
          <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-foreground font-sans">
            Drop it like it's <span className="text-primary italic font-serif">fresh.</span>
          </h1>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            The calmest way to hand off a file or message. No sign-in, no clutter. Just a 6-digit key and a satisfying click.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-2xl">
          <Link href="/upload" className="group block">
            <div className="green-flip h-full flex flex-col items-center justify-center p-12 rounded-3xl border-2 border-primary/20 bg-card shadow-lg hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
              <div className="bg-primary/10 p-6 rounded-full mb-6 group-hover:bg-background/20 transition-colors">
                <UploadCloud className="w-12 h-12 text-primary group-hover:text-background transition-colors" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Upload</h2>
              <p className="text-center opacity-80">Share files or text securely</p>
            </div>
          </Link>
          
          <Link href="/download" className="group block">
            <div className="green-flip h-full flex flex-col items-center justify-center p-12 rounded-3xl border-2 border-primary/20 bg-card shadow-lg hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
              <div className="bg-primary/10 p-6 rounded-full mb-6 group-hover:bg-background/20 transition-colors">
                <DownloadCloud className="w-12 h-12 text-primary group-hover:text-background transition-colors" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Download</h2>
              <p className="text-center opacity-80">Enter a 6-digit key to receive</p>
            </div>
          </Link>
        </div>

        {stats && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-12 border-t border-border/50 w-full max-w-3xl">
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <Activity className="w-4 h-4" />
                <span className="text-sm font-medium uppercase tracking-wider">Active Shares</span>
              </div>
              <span className="text-3xl font-mono font-bold text-foreground">{stats.activeShares}</span>
            </div>
            
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <FileBox className="w-4 h-4" />
                <span className="text-sm font-medium uppercase tracking-wider">Active Files</span>
              </div>
              <span className="text-3xl font-mono font-bold text-foreground">{stats.activeFiles}</span>
            </div>

            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <UploadCloud className="w-4 h-4" />
                <span className="text-sm font-medium uppercase tracking-wider">Data Flowing</span>
              </div>
              <span className="text-3xl font-mono font-bold text-foreground">{formatBytes(stats.totalBytes)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
