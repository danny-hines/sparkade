import { signOutAction } from '../session-actions';

export function SignOutButton() {
  return (
    <form action={signOutAction}>
      <button className="arc-text-button" type="submit">
        Sign out
      </button>
    </form>
  );
}
