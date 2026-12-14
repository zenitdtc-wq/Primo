import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FormattedMessage } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { fetchMyVenues, resolvePostLoginPath } from '@/lib/myVenues';
import { useAuth } from '@/auth/AuthProvider';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshAuth } = useAuth();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const rawNext = searchParams.get('next');

    const completeSignIn = async () => {
      const code = searchParams.get('code');
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          if (active) setFailed(true);
          return;
        }
      }

      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        if (active) setFailed(true);
        return;
      }

      await refreshAuth();
      const venues = rawNext && rawNext.trim() !== '' ? [] : await fetchMyVenues();
      const destination = resolvePostLoginPath(rawNext, venues);
      if (active) {
        navigate(destination, { replace: true });
      }
    };

    void completeSignIn();
    return () => {
      active = false;
    };
  }, [navigate, refreshAuth, searchParams]);

  return (
    <div className="primo-stage">
      <main className="primo-shell" style={{ paddingTop: 64 }}>
        <section className="primo-card primo-card--calm primo-stack">
          {failed ? (
            <>
              <div className="primo-banner primo-banner--err" role="alert">
                <FormattedMessage id="auth.callbackFailed" />
              </div>
              <Link to="/login" className="primo-btn primo-btn-primary">
                <FormattedMessage id="auth.backToLogin" />
              </Link>
            </>
          ) : (
            <p style={{ margin: 0 }}>
              <FormattedMessage id="auth.callbackLoading" />
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
