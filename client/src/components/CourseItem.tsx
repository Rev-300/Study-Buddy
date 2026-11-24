// One course row in the sidebar (see SidebarItem for the behaviour).
import type { Course } from "../types";
import SidebarItem from "./SidebarItem";

type Props = { course: Course; active: boolean; onRename: (name: string) => Promise<void>; onDelete: () => void };

export default function CourseItem({ course, active, onRename, onDelete }: Props) {
  return <SidebarItem label={course.name} to={`/course/${course.id}`} active={active} onRename={onRename} onDelete={onDelete} />;
}
