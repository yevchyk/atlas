import type { GpsStatus } from "./gps-status";

interface Props {
  status: GpsStatus;
  onRetry?: () => void;
}

const privacyNote =
  "Ми зберігаємо лише комірку близько 200 м, де ти зараз, і ніколи — маршрути. Інші гравці не бачать твоєї точної позиції.";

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
          <button type="button" onClick={onRetry}>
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
          <h2>Atlas не бачить, де ти</h2>
          <p>
            Це гра на справжній карті: без твого місцезнаходження не видно, що поруч, і не можна почати бій чи зібрати
            ресурси.
          </p>
          <p>Як увімкнути:</p>
          <ul>
            <li>
              Комп'ютер і Android: натисни на значок зліва від адреси сайту → «Дозволи» або «Налаштування сайту» →
              «Місцезнаходження» → «Дозволити».
            </li>
            <li>
              iPhone: «Параметри» → «Приватність і безпека» → «Служби локації» → «Сайти Safari» → «Питати» або «При
              використанні».
            </li>
          </ul>
          <p className="muted">{privacyNote}</p>
          {onRetry && (
            <button type="button" onClick={onRetry}>
              Я дозволив, спробувати ще раз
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
