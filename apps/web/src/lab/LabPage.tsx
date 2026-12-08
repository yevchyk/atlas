import { labModules } from "./modules";

export function LabPage({ moduleId }: { moduleId?: string | undefined }) {
  const active = labModules.find((m) => m.id === moduleId);

  if (active?.render) {
    return (
      <main className="page">
        <p>
          <a href="#/lab">← Лабораторія</a>
        </p>
        <h1>{active.name}</h1>
        <p className="muted">{active.description}</p>
        {active.render()}
      </main>
    );
  }

  return (
    <main className="page">
      <h1>Лабораторія Atlas</h1>
      <p className="muted">Кожен модуль гри окремо, на тестових даних. Доступно лише в режимі розробки.</p>
      <ul className="modules">
        {labModules.map((module) => (
          <li key={module.id} className={module.status}>
            {module.status === "ready" ? <a href={`#/lab/${module.id}`}>{module.name}</a> : <span>{module.name}</span>}
            <span className="badge">{module.status === "ready" ? "готово" : "заплановано"}</span>
            <div className="muted">{module.description}</div>
          </li>
        ))}
      </ul>
    </main>
  );
}
