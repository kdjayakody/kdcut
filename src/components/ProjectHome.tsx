import { useState } from 'react'
import { loadCatalog, type ProjectRecord } from '../lib/projectCatalog'
import { listTemplates } from '../lib/templates'
import { useProjectStore } from '../store/projectStore'

export function ProjectHome({ onOpen }: { onOpen: () => void }) {
  const [projects, setProjects] = useState<ProjectRecord[]>(() => loadCatalog())
  const createProject = useProjectStore((state) => state.createProject)
  const openProject = useProjectStore((state) => state.openProject)
  const deleteProject = useProjectStore((state) => state.deleteProject)
  const applyTemplate = useProjectStore((state) => state.applyTemplate)
  const importPackage = useProjectStore((state) => state.importPackage)
  const openProjectFromFolder = useProjectStore((state) => state.openProjectFromFolder)
  const loadSampleProject = useProjectStore((state) => state.loadSampleProject)

  const refresh = () => setProjects(loadCatalog())

  return (
    <div className="project-home" data-testid="project-home">
      <header className="project-home-head">
        <h1>KDCut projects</h1>
        <p>Projects stay on this device. Nothing is uploaded.</p>
      </header>
      <div className="project-home-actions">
        <button type="button" className="btn btn-primary" data-testid="new-project" onClick={() => void createProject().then(onOpen)}>
          New project
        </button>
        <button type="button" className="btn" data-testid="home-sample" onClick={() => void loadSampleProject().then(onOpen)}>
          Load sample project
        </button>
        <label className="btn">
          Import .kdcut
          <input
            type="file"
            accept=".kdcut,application/zip"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void importPackage(file).then(onOpen)
              event.target.value = ''
            }}
          />
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => void openProjectFromFolder().then(onOpen)}>
          Open project from folder…
        </button>
      </div>
      <section>
        <h2>On this device</h2>
        {projects.length === 0 ? <p className="hint">No saved projects yet.</p> : null}
        <ul className="project-list">
          {projects.map((project) => (
            <li key={project.id} className="project-card">
              <button
                type="button"
                className="project-open"
                onClick={() => void openProject(project.id).then(onOpen)}
              >
                <strong>{project.name}</strong>
                <span>{new Date(project.updatedAt).toLocaleString()}</span>
                <span>{project.storage === 'folder' ? 'Saved to a folder' : 'Browser storage'}</span>
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  if (!window.confirm(`Delete “${project.name}”? Unused media for this project will be removed.`)) return
                  void deleteProject(project.id).then(refresh)
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Templates</h2>
        <div className="project-home-actions">
          {listTemplates().map((template) => (
            <button
              key={template.id}
              type="button"
              className="btn"
              onClick={() => void applyTemplate(template.id).then(onOpen)}
            >
              {template.name}
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
