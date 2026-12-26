/**
 * Custom hook for fetching dashboard aggregates from /api/metrics
 */

import useSWR, { SWRConfiguration } from "swr";
import { MetricsResponse } from "@/types/metrics";

interface MetricsApiResponse {
  ok: boolean;
  data?: MetricsResponse;
  error?: string;
}

const fetcher = async (url: string): Promise<MetricsResponse> => {
  const res = await fetch(url);
  const json: MetricsApiResponse = await res.json();

  if (!res.ok || !json.ok || !json.data) {
    throw new Error(json.error || "Failed to fetch metrics");
  }

  return json.data;
};

const swrConfig: SWRConfiguration<MetricsResponse, Error> = {
  refreshInterval: 30000, // aggregates change slowly; no need for useIncidents' 5s cadence
  revalidateOnFocus: true,
  errorRetryCount: 3,
  errorRetryInterval: 5000,
};

export function useMetrics() {
  const { data, error, isLoading } = useSWR<MetricsResponse, Error>(
    "/api/metrics",
    fetcher,
    swrConfig
  );

  return { metrics: data, isLoading, error };
}
