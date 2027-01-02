import { DEMO_CUSTOMER_EMAIL, DEMO_PASSWORD, loginSchema, type LoginInput } from '@reservex/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, Navigate } from 'react-router';
import { WakingNotice } from '@/components/WakingNotice';
import { Button } from '@/components/ui/button';
import { FieldError, FieldGroup } from '@/components/ui/field';
import { toast } from '@/components/ui/toast';
import { retryDelay, shouldRetry } from '@/lib/retry';
import { useIsWaking } from '@/lib/useIsWaking';
import { zodResolver } from '@/lib/zodResolver';
import { TextField } from '../components/TextField';
import { showServerError } from '../errors';
import { useSession } from '../session';
import { useRedirectTarget } from '../useRedirectTarget';
import { usePageTitle } from '@/lib/usePageTitle';

export function LoginPage() {
  usePageTitle('Sign in');
  const { status, signIn } = useSession();
  const { from } = useRedirectTarget();
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const login = useMutation({
    mutationFn: signIn,
    retry: shouldRetry,
    retryDelay,
    onSuccess: () => {
      toast.add({ title: 'Signed in', type: 'success' });
    },
    onError: (error) => {
      showServerError(error, ['email', 'password'], setError);
    },
  });
  const isWaking = useIsWaking({ active: login.isPending, failureCount: login.failureCount });

  if (status === 'authenticated') return <Navigate to={from} replace />;

  return (
    <section className="mx-auto max-w-sm space-y-5">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      {isWaking && <WakingNotice />}
      {errors.root && <FieldError>{errors.root.message}</FieldError>}
      <form
        noValidate
        onSubmit={(event) => {
          clearErrors('root');
          void handleSubmit((values) => {
            login.mutate(values);
          })(event);
        }}
      >
        <FieldGroup>
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            error={errors.password?.message}
            {...register('password')}
          />
          <Button type="submit" className="h-11" disabled={login.isPending}>
            {login.isPending ? 'Signing in...' : 'Sign in'}
          </Button>
        </FieldGroup>
      </form>
      <Button
        variant="outline"
        className="h-11 w-full"
        disabled={login.isPending}
        onClick={() => {
          clearErrors();
          login.mutate({ email: DEMO_CUSTOMER_EMAIL, password: DEMO_PASSWORD });
        }}
      >
        Continue as demo customer
      </Button>
      <p className="text-sm">
        New here?{' '}
        <Link to="/register" state={{ from }} className="underline">
          Create an account
        </Link>
      </p>
    </section>
  );
}
