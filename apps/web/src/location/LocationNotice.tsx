import type { GpsStatus } from "./gps-status";

interface Props {
  status: GpsStatus;
  onRetry?: () => void;
}

const privacyNote =
  "Ми зберігаємо лише клітинку мапи близько 200 м, де ти зараз, і ніколи маршрути. Інші гравці не бачать твоєї точної позиції.";

const onIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/**
 * Explains to the player what is going on with their location. Renders nothing when the GPS works.
 * Blocking states (denied, unsupported, insecure) say exactly what to do next.
 */
export function LocationNotice({ status, onRetry }: Props) {
  if (status.kind === "active" || status.kind === "idle") return null;

  if (status.kind === "waiting") {
    return (
      <div className="notice" role="status">
        Шукаємо, де ти… Дозволь браузеру доступ до місцезнаходження, якщо він питає.
      </div>
    );
  }

  if (status.kind === "timeout" || status.kind === "unavailable") {
    return (
      <div className="notice" role="status">
        {status.kind === "timeout"
          ? "Телефон довго не може визначити, де ти. Вийди ближче до вікна або на вулицю."
          : "Зараз не вдається визначити місцезнаходження. Перевір, чи увімкнена геолокація на пристрої."}{" "}
        {onRetry && (
          <button type="button" className="fb-main" onClick={onRetry}>
            Спробувати ще раз
          </button>
        )}
      </div>
    );
  }

  return (
    <section className="notice notice-blocking" role="alert">
      {status.kind === "denied" && (
        <>
          <h2>Гра не бачить, де ти</h2>
          <p>
            Гра йде на справжній мапі. Без місцезнаходження не видно, хто поруч, і не можна нападати чи кликати бійців.
          </p>
          <p>
            <b>Як увімкнути.</b>{" "}
            {onIphone()
              ? "«Параметри», «Приватність і безпека», «Служби локації», «Сайти Safari», там обери «При використанні»."
              : "Торкнись значка зліва від адреси сайту, відкрий «Дозволи» і дозволь «Місцезнаходження»."}
          </p>
          <p className="muted">{privacyNote}</p>
          {onRetry && (
            <button type="button" className="fb-main" onClick={onRetry}>
              Готово, спробувати ще раз
            </button>
          )}
        </>
      )}
      {status.kind === "insecure" && (
        <>
          <h2>Геолокація працює лише через захищене з'єднання</h2>
          <p>
            Браузер дає місцезнаходження тільки сайтам на https:// або на localhost. Якщо ти відкрив гру з телефону за
            адресою на кшталт http://192.168…, відкрий її через https (наприклад, через тунель) або на комп'ютері через
            localhost.
          </p>
        </>
      )}
      {status.kind === "unsupported" && (
        <>
          <h2>Цей браузер не вміє визначати місцезнаходження</h2>
          <p>Відкрий гру в Chrome, Safari або Firefox на телефоні.</p>
        </>
      )}
      {import.meta.env.DEV && (
        <p className="muted">
          Розробка: можна поставити позицію в <a href="#/lab/location">симуляторі локації</a>.
        </p>
      )}
    </section>
  );
}
