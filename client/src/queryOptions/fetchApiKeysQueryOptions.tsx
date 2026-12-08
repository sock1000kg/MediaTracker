import { getApiKeys } from "@/api/apiKey";
import type { ApiKey } from "@/types/mainTypes";
import { refetchIfInvalidated } from "./refetchIfInvalidated"
import type { UseQueryOptions } from "@tanstack/react-query";

export const fetchApiKeysQueryOptions = (): UseQueryOptions<ApiKey[], Error> => ({
    queryKey: ["apiKeys"],
    queryFn: getApiKeys,
    refetchOnMount: refetchIfInvalidated
})