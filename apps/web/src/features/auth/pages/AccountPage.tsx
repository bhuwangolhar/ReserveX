import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { useSession } from '../session';
import { usePageTitle } from '@/lib/usePageTitle';

export function AccountPage() {
  usePageTitle('Your account');
  const { user, signOut } = useSession();
  const navigate = useNavigate();
  const logout = useMutation({
    mutationFn: async () => {
      // Leave the protected page first, or its guard would redirect to sign-in.
      await navigate('/');
      await signOut();
    },
    onSuccess: () => {
      toast.add({ title: 'Signed out', type: 'success' });
    },
    onError: () => {
      toast.add({ title: 'Could not sign out. You are still signed in.', type: 'error' });
    },
  });

  if (!user) return null;

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Your account</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 break-all">
        <dt className="text-muted-foreground">Name</dt>
        <dd>{user.fullName}</dd>
        <dt className="text-muted-foreground">Email</dt>
        <dd>{user.email}</dd>
        <dt className="text-muted-foreground">Phone</dt>
        <dd>{user.phone ?? 'Not added'}</dd>
      </dl>
      <Button
        variant="outline"
        className="h-11"
        disabled={logout.isPending}
        onClick={() => {
          logout.mutate();
        }}
      >
        Sign out
      </Button>
    </section>
  );
}
