import { usePageTitle } from '@/lib/usePageTitle';
export function RouteErrorPage() {
  usePageTitle('Something went wrong');
  return (
    <section role="alert" className="p-6">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <a href="/" className="underline">
        Reload the app
      </a>
    </section>
  );
}
