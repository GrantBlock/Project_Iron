import { Icon, type IconName } from "./Icon";

export function EmptyState({ icon, title, children }: { icon: IconName; title: string; children: string }) {
  return (
    <div className="empty-state" data-testid="empty-state">
      <span className="empty-state__icon">
        <Icon name={icon} size={28} />
      </span>
      <h2 className="empty-state__title">{title}</h2>
      <p className="empty-state__body">{children}</p>
    </div>
  );
}
