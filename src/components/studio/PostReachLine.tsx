import { FormattedMessage } from 'react-intl';
import type { PostReach } from '@/lib/postReach';

/**
 * P10 Deel B — "Verstuurd naar X volgers · Y keer geopend · Z keer bekeken" under a post in Studio and /zaak.
 * Only rendered for posts that have counters (posts published after P10); never shown to customers.
 */
export function PostReachLine({ postId, reach }: { postId: string; reach: PostReach | undefined }) {
  if (!reach) return null;
  return (
    <p className="primo-post-reach" data-testid="post-reach" data-post-id={postId}>
      <FormattedMessage
        id="studio.reachLine"
        values={{ sent: reach.recipients, opened: reach.opened, viewed: reach.viewed }}
      />
    </p>
  );
}
