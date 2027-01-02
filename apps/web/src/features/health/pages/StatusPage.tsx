import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { useMetadata } from '@/features/system/hooks';
import { useIsSlow } from '@/lib/useIsSlow';
import { useHealth } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

export function StatusPage() {
  usePageTitle('System status');
  const seed = useMetadata('seed.version');
  const { data, error, isPending, isError, isFetching, failureCount, refetch } = useHealth();
  const isRetrying = isFetching && failureCount > 0;
  const isSlow = useIsSlow(isFetching);
  const isWaking = isRetrying || isSlow;

  async function checkAgain() {
    const result = await refetch();
    toast.add(
      result.isError
        ? { title: 'API check failed', type: 'error' }
        : { title: 'API is healthy', type: 'success' },
    );
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">System status</h1>

      {(isPending || isWaking) && (
        <p role="status">
          {isWaking ? 'Server is waking up (about 1 min). Please wait...' : 'Checking the API...'}
        </p>
      )}

      {isError && !isWaking && (
        <p role="alert" className="text-destructive">
          {error.message}
        </p>
      )}

      {data && (
        <Table>
          <TableBody>
            <TableRow>
              <TableHead scope="row">API</TableHead>
              <TableCell>{data.status}</TableCell>
            </TableRow>
            <TableRow>
              <TableHead scope="row">Uptime</TableHead>
              <TableCell>{data.uptimeSeconds} s</TableCell>
            </TableRow>
            <TableRow>
              <TableHead scope="row">Seed version</TableHead>
              <TableCell>
                {seed.data?.value ?? (seed.isPending ? 'loading...' : 'unavailable')}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      )}

      {!isPending && (
        <Button
          className="h-11"
          disabled={isFetching}
          onClick={() => {
            void checkAgain();
          }}
        >
          {isError ? 'Try again' : 'Check again'}
        </Button>
      )}
    </section>
  );
}
