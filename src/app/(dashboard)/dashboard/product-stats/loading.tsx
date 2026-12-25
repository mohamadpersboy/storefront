import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function ProductStatsLoading() {
  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <Skeleton className="h-11 w-full sm:w-72" />
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
      <Card className="p-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="mb-3 h-20 w-full last:mb-0" />
        ))}
      </Card>
    </div>
  );
}
