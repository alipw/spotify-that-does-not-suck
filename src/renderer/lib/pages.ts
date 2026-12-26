import type { Page, Track } from '@shared/types'
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

/** A list that arrives in pages, as one list. */
export function useTracks(query: UseInfiniteQueryResult<InfiniteData<Page<Track>>>) {
  const { data, hasNextPage, isFetching, isError, fetchNextPage } = query
  const tracks = useMemo(() => data?.pages.flatMap((page) => page.items) ?? [], [data])
  const loadMore = useCallback(() => {
    // After a failure, wait for the person to ask again.
    if (hasNextPage && !isFetching && !isError) void fetchNextPage()
  }, [hasNextPage, isFetching, isError, fetchNextPage])
  return { tracks, total: data?.pages[0]?.total ?? 0, loadMore }
}
