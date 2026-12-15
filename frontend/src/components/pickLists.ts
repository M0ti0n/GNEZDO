import { useEffect, useMemo, useState } from "react";
import { api, type PartFacets, type ProjectOption } from "../api/api";
import type { ComboOption } from "./Combobox";
import { loadLocalMachines } from "../job/machine";
import { techMaterials, techThicknesses } from "../job/technology";

/** Materials, thicknesses and projects for the drop-down lists, loaded once per form. */
export function usePickLists(material: string) {
  const [facets, setFacets] = useState<PartFacets>({ materials: [], thicknesses: [] });
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [regular, setRegular] = useState<string[]>([]);
  useEffect(() => {
    api.partFacets().then(setFacets).catch(() => undefined);
    api.projectOptions().then(setProjects).catch(() => undefined);
    api.customers().then(setRegular).catch(() => undefined);
  }, []);

  const lists = useMemo(() => {
    const m = material.trim().toLowerCase();
    // thicknesses used with the chosen material; all of them while no material is chosen
    const known = facets.thicknesses.filter((t) => !m || t.material.toLowerCase() === m);
    const thick = [...new Set((known.length ? known : facets.thicknesses).map((t) => t.thicknessMm))].sort((a, b) => a - b);
    return {
      materials: facets.materials.map((v): ComboOption => ({ value: v })),
      thicknesses: thick.map((t): ComboOption => ({ value: String(t), label: `${t} mm` })),
      projects: projects.map((p): ComboOption => ({ value: p.code, hint: [p.name, p.customer].filter(Boolean).join(" · ") || undefined })),
    };
  }, [facets, projects, material]);

  // what the machines' Technology tables have (a new part's or sheet's material and thickness come
  // from there; with no material tags anywhere yet, anything can be typed as before)
  const tech = useMemo(() => {
    const sets = loadLocalMachines().list.map((m) => m.technologies);
    const mats = techMaterials(sets);
    const thick = techThicknesses(sets, mats.length ? material : "");
    const strict = mats.length > 0;
    const canonMaterial = (v: string) => mats.find((x) => x.toLowerCase() === v.trim().toLowerCase());
    return {
      /** only the Technology tables' materials and thicknesses can be chosen */
      strict,
      techMaterials: mats.map((v): ComboOption => ({ value: v })),
      techThicknesses: thick.map((t): ComboOption => ({ value: String(t), label: `${t} mm` })),
      /** the material as the Technology table spells it (undefined: not there) */
      canonMaterial,
      materialOk: (v: string) => !strict || !!canonMaterial(v),
      thicknessOk: (v: string | number) => !strict || thick.some((t) => Math.abs(t - Number(v)) < 1e-6),
    };
  }, [material]);

  /** Is this project saved in the database (empty = no project, also fine)? */
  const projectKnown = (code: string) => !code.trim() || projects.some((p) => p.code.toLowerCase() === code.trim().toLowerCase());

  /** Saves a new project and adds it to the list. */
  const createProject = async (code: string) => {
    const p = await api.createProject(code);
    setProjects((list) => [p, ...list]);
  };

  /** The customers to choose from: the regular ones (Settings → Projects and parts), then any other a project has. */
  const customers = useMemo(() => {
    const seen = new Set(regular.map((c) => c.toLowerCase()));
    const more = [...new Set<string>(projects.map((p) => p.customer?.trim() ?? "").filter((c) => c && !seen.has(c.toLowerCase())))].sort((a, b) => a.localeCompare(b));
    return [...regular, ...more];
  }, [regular, projects]);
  /** A saved project's customer ("" none; undefined: no such project). */
  const customerOf = (code: string) => projects.find((p) => p.code.toLowerCase() === code.trim().toLowerCase())?.customer ?? (projectKnown(code) && code.trim() ? "" : undefined);
  /** Sets a saved project's customer (it is the project's: every part of it shows it). */
  const setCustomer = async (code: string, customer: string) => {
    const p = await api.setProjectCustomer(code, customer);
    setProjects((list) => list.map((x) => (x.code.toLowerCase() === p.code.toLowerCase() ? p : x)));
  };

  return { ...lists, ...tech, projectKnown, createProject, projectsLoaded: projects.length > 0, customers, customerOf, setCustomer };
}
