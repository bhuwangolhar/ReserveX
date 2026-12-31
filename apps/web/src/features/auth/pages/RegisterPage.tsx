import { registerSchema, type RegisterInput } from '@reservex/shared';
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

export function RegisterPage() {
  usePageTitle('Create account');
  const { status, register: createAccount } = useSession();
  const { from } = useRedirectTarget();
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', password: '' },
  });
  const signUp = useMutation({
    mutationFn: createAccount,
    retry: shouldRetry,
    retryDelay,
    onSuccess: () => {
      toast.add({ title: 'Account created', type: 'success' });
    },
    onError: (error) => {
      showServerError(error, ['fullName', 'email', 'phone', 'password'], setError);
    },
  });
  const isWaking = useIsWaking({ active: signUp.isPending, failureCount: signUp.failureCount });

  if (status === 'authenticated') return <Navigate to={from} replace />;

  return (
    <section className="mx-auto max-w-sm space-y-5">
      <h1 className="text-2xl font-semibold">Create account</h1>
      {isWaking && <WakingNotice />}
      {errors.root && <FieldError>{errors.root.message}</FieldError>}
      <form
        noValidate
        onSubmit={(event) => {
          clearErrors('root');
          void handleSubmit((values) => {
            signUp.mutate(values);
          })(event);
        }}
      >
        <FieldGroup>
          <TextField
            label="Full name"
            autoComplete="name"
            error={errors.fullName?.message}
            {...register('fullName')}
          />
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <TextField
            label="Phone (optional)"
            type="tel"
            autoComplete="tel"
            error={errors.phone?.message}
            {...register('phone', {
              // The API rejects an empty string: leave the field out instead.
              setValueAs: (value: string | undefined) => value?.trim() || undefined,
            })}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete="new-password"
            error={errors.password?.message}
            {...register('password')}
          />
          <Button type="submit" className="h-11" disabled={signUp.isPending}>
            {signUp.isPending ? 'Creating account...' : 'Create account'}
          </Button>
        </FieldGroup>
      </form>
      <p className="text-sm">
        Already registered?{' '}
        <Link to="/login" state={{ from }} className="underline">
          Sign in
        </Link>
      </p>
    </section>
  );
}
