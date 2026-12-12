import type { TeamDetail, TeamMemberDetail } from '@/lib/teams/readModel';

function roleText(member: TeamMemberDetail): string {
  if (member.isOwner) return 'Owner';
  return member.role === 'admin' ? 'Admin' : 'Member';
}

function nameText(member: TeamMemberDetail): string {
  return member.displayName || member.email || 'Teammate';
}

/** The team home: name, your role, seats and the active members. */
export default function TeamDetailView({ team }: { team: TeamDetail }) {
  const viewerText =
    team.viewerRole === 'owner'
      ? 'the owner'
      : team.viewerRole === 'admin'
        ? 'an admin'
        : 'a member';

  return (
    <div className="team-detail">
      <p className="account-card-kicker">Team</p>
      <h1 className="team-title">{team.name}</h1>
      <p className="team-meta">
        You are {viewerText}. {team.activeSeats} active{' '}
        {team.activeSeats === 1 ? 'seat' : 'seats'}.
      </p>

      <section className="account-card team-card">
        <h2 className="account-card-heading">Members</h2>
        <ul className="team-member-list">
          {team.members.map((member) => (
            <li key={member.userId} className="team-member">
              <div className="team-member-main">
                <strong className="team-member-name">
                  {nameText(member)}
                  {member.isViewer ? <span className="team-you">You</span> : null}
                </strong>
                {member.email && member.email !== nameText(member) ? (
                  <span className="team-member-email">{member.email}</span>
                ) : null}
              </div>
              <span className="team-member-role">{roleText(member)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
