import bcrypt from "bcryptjs";
import { GoalStatus, PrismaClient, UserRole } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.refreshToken.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.progressUpdate.deleteMany();
  await prisma.approval.deleteMany();
  await prisma.goalAssignment.deleteMany();
  await prisma.milestone.deleteMany();
  await prisma.goal.deleteMany();
  await prisma.teamMember.deleteMany();
  await prisma.user.deleteMany();
  await prisma.team.deleteMany();
  await prisma.department.deleteMany();
  await prisma.organization.deleteMany();

  const organization = await prisma.organization.create({ data: { name: "Atomberg Technologies" } });
  const sales = await prisma.department.create({ data: { organizationId: organization.id, name: "Sales", description: "Revenue and customer growth" } });
  const operations = await prisma.department.create({ data: { organizationId: organization.id, name: "Operations", description: "Supply chain and operational excellence" } });
  const people = await prisma.department.create({ data: { organizationId: organization.id, name: "People", description: "Human resources and culture" } });
  const technology = await prisma.department.create({ data: { organizationId: organization.id, name: "Technology", description: "Product engineering and platform" } });

  const salesTeam = await prisma.team.create({ data: { organizationId: organization.id, departmentId: sales.id, name: "Enterprise Sales", description: "B2B growth team" } });
  const opsTeam = await prisma.team.create({ data: { organizationId: organization.id, departmentId: operations.id, name: "Operations Hub", description: "Plant and logistics operations" } });
  const peopleTeam = await prisma.team.create({ data: { organizationId: organization.id, departmentId: people.id, name: "People Excellence", description: "Employee experience" } });
  const techTeam = await prisma.team.create({ data: { organizationId: organization.id, departmentId: technology.id, name: "Platform Engineering", description: "Core product engineering" } });

  const passwordHash = await bcrypt.hash("password123", 12);
  const admin = await prisma.user.create({ data: { organizationId: organization.id, departmentId: people.id, teamId: peopleTeam.id, name: "Admin HR", email: "admin@atomberg.com", passwordHash, role: UserRole.ADMIN } });
  const salesManager = await prisma.user.create({ data: { organizationId: organization.id, departmentId: sales.id, teamId: salesTeam.id, managerId: admin.id, name: "Rajesh Kumar", email: "rajesh@atomberg.com", passwordHash, role: UserRole.MANAGER } });
  const opsManager = await prisma.user.create({ data: { organizationId: organization.id, departmentId: operations.id, teamId: opsTeam.id, managerId: admin.id, name: "Meera Patel", email: "meera@atomberg.com", passwordHash, role: UserRole.MANAGER } });
  const techManager = await prisma.user.create({ data: { organizationId: organization.id, departmentId: technology.id, teamId: techTeam.id, managerId: admin.id, name: "Arjun Rao", email: "arjun@atomberg.com", passwordHash, role: UserRole.MANAGER } });

  const employeeSeeds = [
    ["Priya Sharma", "priya@atomberg.com", sales.id, salesTeam.id, salesManager.id],
    ["Anita Singh", "anita@atomberg.com", sales.id, salesTeam.id, salesManager.id],
    ["Karan Mehta", "anita2@atomberg.com", sales.id, salesTeam.id, salesManager.id],
    ["Neha Iyer", "neha@atomberg.com", sales.id, salesTeam.id, salesManager.id],
    ["Vikram Nair", "vikram@atomberg.com", operations.id, opsTeam.id, opsManager.id],
    ["Dev Malhotra", "dev@atomberg.com", operations.id, opsTeam.id, opsManager.id],
    ["Sana Khan", "sana@atomberg.com", operations.id, opsTeam.id, opsManager.id],
    ["Rohan Das", "rohan@atomberg.com", operations.id, opsTeam.id, opsManager.id],
    ["Aisha Kapoor", "aisha@atomberg.com", people.id, peopleTeam.id, admin.id],
    ["Rahul Sen", "rahul@atomberg.com", people.id, peopleTeam.id, admin.id],
    ["Pooja Verma", "pooja@atomberg.com", technology.id, techTeam.id, techManager.id],
    ["Ishaan Gupta", "ishaan@atomberg.com", technology.id, techTeam.id, techManager.id],
    ["Maya Reddy", "maya@atomberg.com", technology.id, techTeam.id, techManager.id],
    ["Kabir Bose", "kabir@atomberg.com", technology.id, techTeam.id, techManager.id],
    ["Leena Joseph", "leena@atomberg.com", technology.id, techTeam.id, techManager.id],
  ] as const;

  const employees = [];
  for (const [name, email, departmentId, teamId, managerId] of employeeSeeds) {
    employees.push(await prisma.user.create({
      data: { organizationId: organization.id, departmentId, teamId, managerId, name, email, passwordHash, role: UserRole.EMPLOYEE },
    }));
  }

  const categories = ["Revenue Growth", "Customer Success", "Operational Excellence", "Innovation", "People & Culture", "Cost Optimization"];
  const titles = [
    "Achieve quarterly sales revenue", "Improve customer satisfaction", "Reduce order turnaround time",
    "Launch a new digital workflow", "Complete leadership training", "Optimize logistics spend",
    "Increase qualified pipeline", "Improve onboarding completion", "Reduce manufacturing defects",
    "Deliver platform reliability", "Reduce support response time", "Improve employee engagement",
  ];
  let goalIndex = 0;
  for (const employee of employees) {
    for (let index = 0; index < 2; index++) {
      goalIndex++;
      const status = goalIndex % 5 === 0 ? GoalStatus.PENDING_APPROVAL : goalIndex % 7 === 0 ? GoalStatus.REJECTED : goalIndex % 3 === 0 ? GoalStatus.IN_PROGRESS : GoalStatus.APPROVED;
      const numeric = goalIndex % 4 !== 0;
      await prisma.goal.create({
        data: {
          organizationId: organization.id,
          departmentId: employee.departmentId,
          teamId: employee.teamId,
          ownerId: employee.id,
          title: `${titles[(goalIndex - 1) % titles.length]} ${goalIndex}`,
          description: "Measure measurable business impact with clear ownership and quarterly checkpoints.",
          category: categories[(goalIndex - 1) % categories.length],
          thrustArea: categories[(goalIndex - 1) % categories.length],
          uom: numeric ? "Numeric (Higher is Better)" : "Timeline",
          targetValue: numeric ? 100 + goalIndex * 10 : null,
          deadline: numeric ? null : new Date("2027-03-31"),
          weightage: index === 0 ? 60 : 40,
          progress: goalIndex % 4 * 20,
          status,
          locked: status === GoalStatus.APPROVED || status === GoalStatus.IN_PROGRESS,
        },
      });
    }
  }

  await prisma.notification.createMany({
    data: [
      { userId: salesManager.id, title: "Pending approvals", detail: "Team goals require your review", severity: "warning" },
      { userId: opsManager.id, title: "Overdue check-in", detail: "A quarterly check-in is overdue", severity: "danger" },
      { userId: employees[0].id, title: "Goal approved", detail: "A submitted goal has been approved", severity: "success", unread: true },
      { userId: techManager.id, title: "Deadline reminder", detail: "Platform milestones are due this month", severity: "info" },
    ],
  });

  await prisma.auditLog.createMany({
    data: [
      { organizationId: organization.id, userId: admin.id, action: "LOGIN", resource: "authentication", metadata: { name: admin.name } },
      { organizationId: organization.id, userId: salesManager.id, action: "GOAL_APPROVED", resource: "goal", metadata: { title: "Achieve quarterly sales revenue" } },
      { organizationId: organization.id, userId: employees[0].id, action: "PROGRESS_UPDATED", resource: "goal", metadata: { progress: 60 } },
    ],
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
