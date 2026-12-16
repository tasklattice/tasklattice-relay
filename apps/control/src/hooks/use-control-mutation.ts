import {
  useMutation,
  useQueryClient,
  type QueryKey,
  type UseMutationOptions,
  type UseMutationResult,
} from "@tanstack/react-query";

export interface ControlMutationOptions<
  TData,
  TVariables = void,
  TError = Error,
  TContext = unknown,
> extends Omit<UseMutationOptions<TData, TError, TVariables, TContext>, "onSuccess"> {
  /** Query keys automatically invalidated in parallel after `mutationFn` succeeds. */
  invalidateKeys?:
    | readonly QueryKey[]
    | ((data: TData, variables: TVariables) => readonly QueryKey[]);
  onSuccess?: (data: TData, variables: TVariables, context: TContext) => void | Promise<unknown>;
}

/**
 * Standard TanStack Query mutation wrapper for Control plane screens.
 * Eliminates repeated `useQueryClient()` + `Promise.all(invalidateQueries)` boilerplate.
 */
export function useControlMutation<
  TData,
  TVariables = void,
  TError = Error,
  TContext = unknown,
>(
  options: ControlMutationOptions<TData, TVariables, TError, TContext>,
): UseMutationResult<TData, TError, TVariables, TContext> {
  const queryClient = useQueryClient();
  const { invalidateKeys, onSuccess, ...rest } = options;

  return useMutation<TData, TError, TVariables, TContext>({
    ...rest,
    onSuccess: async (data, variables, context) => {
      if (invalidateKeys) {
        const keys = typeof invalidateKeys === "function"
          ? invalidateKeys(data, variables)
          : invalidateKeys;
        if (keys.length) {
          await Promise.all(
            keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
          );
        }
      }
      await onSuccess?.(data, variables, context);
    },
  });
}
