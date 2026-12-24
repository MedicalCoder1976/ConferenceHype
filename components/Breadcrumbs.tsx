import Link from "next/link";
import type { Crumb } from "@/lib/seo/site";

export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap gap-x-2 gap-y-1 text-xs font-black uppercase">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={crumb.path} className="flex min-w-0 gap-2">
              {last ? (
                <span aria-current="page" className="line-clamp-1 text-ink/60">{crumb.name}</span>
              ) : (
                <>
                  <Link href={crumb.path} className="text-broadcast hover:underline">{crumb.name}</Link>
                  <span aria-hidden="true" className="text-ink/40">/</span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
