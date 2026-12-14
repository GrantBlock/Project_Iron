import { Icon, type IconName } from "./Icon";

export type ActionCardProps = {
  /** Small name above the label (the app it opens). */
  eyebrow: string;
  label: string;
  icon: IconName;
  /** The hero card is the gold one. */
  hero?: boolean;
  onSelect: () => void;
};

export function ActionCard({ eyebrow, label, icon, hero = false, onSelect }: ActionCardProps) {
  return (
    <button type="button" className={`action-card${hero ? " action-card--hero" : ""}`} data-testid="action-card" onClick={onSelect}>
      <span className="action-card__top">
        <span className="action-card__icon">
          <Icon name={icon} size={hero ? 22 : 20} strokeWidth={1.6} />
        </span>
        {hero ? (
          <span className="action-card__go">
            <Icon name="arrowUpRight" size={18} strokeWidth={2} />
          </span>
        ) : null}
      </span>
      <span className="action-card__text">
        <span className="action-card__eyebrow">{eyebrow}</span>
        <span className="action-card__label">{label}</span>
      </span>
    </button>
  );
}
