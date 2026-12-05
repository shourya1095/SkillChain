"use client";
import { useQuery } from "@tanstack/react-query";
import { fetchJson, type JobMeta } from "@/lib/ipfs";

export function useJobMeta(uri?: string) {
  return useQuery({ queryKey: ["ipfs", uri], queryFn: () => fetchJson<JobMeta>(uri), enabled: !!uri, staleTime: Infinity });
}

export function JobTitle({ uri, fallback }: { uri?: string; fallback: string }) {
  const { data } = useJobMeta(uri);
  return <>{data?.title || fallback}</>;
}
