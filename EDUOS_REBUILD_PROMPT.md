# EduProject — Feature Expansion & Integration Prompt

You are working on an **existing EduProject school management system**.

Your job is to **continue and improve the existing project**, NOT rebuild it from scratch.

## CRITICAL RULES

1. **Do NOT remove any existing feature.**
2. **Do NOT replace working functionality unnecessarily.**
3. Before implementing anything, inspect the existing codebase, database, UI, authentication, routes, APIs, components, and current features.
4. If a requested feature already exists:

   * Keep it.
   * Improve it only if necessary.
   * Do not create a duplicate version.
5. If a requested feature partially exists:

   * Extend the existing implementation.
   * Preserve existing data and functionality.
6. If a requested feature does not exist:

   * Implement it cleanly using the project's existing architecture, design system, database conventions, and coding patterns.
7. Do not create isolated modules that do not integrate with the rest of EduProject.
8. Preserve existing database data.
9. Use proper validation, error handling, loading states, empty states, and permission checks.
10. Keep the UI consistent with the existing EduProject design.
11. Make the system responsive for desktop, tablet, and mobile.
12. Do not hard-code school-specific information where configurable settings should be used.
13. Do not finish by simply creating mock screens. Features must work end-to-end with the database/backend where applicable.

---

# 1. STUDENT MANAGEMENT ENHANCEMENTS

Extend the existing student management system with the following features.

## Emergency Contacts

Allow each student to have emergency contact information.

Include:

* Contact name
* Relationship to student
* Phone number
* Alternative phone number
* Address
* Primary emergency contact
* Multiple emergency contacts
* Emergency contact history where appropriate

Validate phone numbers and required fields.

---

## Address Information

Add complete student address information.

Support:

* Country
* Region/state
* City
* Sub-city/district where applicable
* Woreda
* Kebele
* Specific address
* Postal code where applicable

Do not force fields that are not applicable.

---

## Previous School Information

Allow the registrar to record:

* Previous school name
* Previous school address
* Previous grade/class
* Previous school contact information
* Date attended
* Reason for leaving
* Supporting documents

---

## Admission History

Create a student admission history.

Track:

* Admission date
* Admission type
* Academic year
* Grade at admission
* Section
* Admission status
* Previous school
* Admission notes
* Registrar/user who processed admission

Keep historical admission records instead of overwriting important historical data.

---

## Student Status

Support configurable student statuses such as:

* Active
* Inactive
* Graduated
* Transferred
* Withdrawn
* Suspended
* Expelled
* Other configurable statuses

Changing a status should be recorded in the student's history.

---

## Student Promotion

Implement student promotion functionality.

Allow authorized users to:

* Promote individual students
* Promote multiple students in bulk
* Select source academic year
* Select destination academic year
* Select current grade/class
* Select destination grade/class
* Assign sections
* Review students before promotion
* Confirm promotion

Prevent accidental duplicate promotions.

Keep promotion history.

---

## Student Transfer

Implement student transfer management.

Support:

* Internal class/section transfer
* Internal school transfer where applicable
* External school transfer
* Transfer date
* Destination
* Reason
* Notes
* Supporting documents
* Authorized user
* Transfer history

Do not delete the student's historical records when transferring them.

---

## Student Graduation

Implement graduation management.

Allow authorized users to:

* Mark students as graduated
* Select graduation year
* Record graduation date
* Record graduating class
* Generate graduation records
* Preserve academic history

Graduated students must remain searchable in historical records.

---

## Student Document Storage

Create a document section in each student profile.

Allow authorized users to upload and manage documents such as:

* Identification documents
* Admission documents
* Previous school documents
* Certificates
* Transfer documents
* Medical/emergency documents where appropriate
* Other school documents

Support:

* Upload
* Download
* Preview where possible
* Delete with permission
* Document type
* Description
* Upload date
* Uploaded by
* Version/history where appropriate

Use secure file handling.

---

## Bulk and Single Student/Data Import

Support both:

### Single student creation

Allow authorized staff to manually create students.

### Bulk import

Allow importing student data through supported structured files such as CSV/Excel if the existing system supports them.

The import process should include:

**Upload → Validate → Preview → Show errors → Confirm → Import**

Do not partially import invalid data without clearly informing the user.

Show:

* Successful records
* Failed records
* Duplicate records
* Missing required fields
* Validation errors

Provide a downloadable import template.

---

## Student Profile History

Create a reliable history/audit timeline for important student changes.

Track events such as:

* Admission
* Promotion
* Transfer
* Status changes
* Class changes
* Section changes
* Document changes
* Important profile updates

Show:

* What changed
* Previous value where appropriate
* New value
* Date/time
* User who made the change

---

# STUDENT ID / CARD SYSTEM

Implement a complete student ID card system.

## Generate Student ID Cards

Allow authorized users to generate:

* Individual student card
* Bulk student cards
* Cards for an entire class
* Cards for an entire grade

Cards should use the school's configured:

* Logo
* Name
* Address
* Contact information
* Branding

Student cards can contain:

* Student photo
* Student name
* Student ID
* Grade
* Section
* Academic year
* School name
* QR code/barcode
* Card issue date
* Expiration date where applicable

---

## QR Code / Barcode

Generate a unique QR code or barcode for each student card.

The code must identify the student securely without exposing unnecessary sensitive information.

Use the code for supported features such as:

* Student identification
* Attendance
* Verification
* Student lookup

Do not expose passwords or sensitive personal information inside the QR/barcode.

---

## Printable Cards

Provide a professional printable card layout.

Support:

* Individual printing
* Bulk printing
* Print preview
* PDF generation where supported

---

## Card Renewal

Allow authorized users to:

* Renew expired cards
* Issue replacement cards
* Record renewal date
* Record reason for replacement
* Maintain card history

---

## Card Status

Support:

* Active
* Expired
* Lost
* Damaged
* Replaced
* Suspended

Maintain card history instead of simply overwriting old card records.

---

# 2. ACADEMIC MANAGEMENT

Extend the existing academic system with the following.

## Teacher Assignments

Allow administrators/academic staff to assign teachers to:

* Subjects
* Classes
* Sections
* Academic years
* Terms/semesters

Example:

**Grade 10 → Section A → Mathematics → Teacher X**

Prevent conflicting or invalid assignments.

---

## Class Teacher Assignment

Allow authorized users to assign a class/homeroom teacher to a class.

Support:

* Class
* Section
* Academic year
* Teacher
* Assignment start date
* Assignment end date where applicable

Maintain assignment history.

---

## Subject Teacher Assignment

Allow specific subject teachers to be assigned to classes/sections.

Support multiple teachers where the school's academic structure requires it.

---

## Curriculum Management

Create a configurable curriculum system.

Support:

* Academic year
* Grade
* Subject
* Subject code
* Credit/hour information where applicable
* Curriculum version
* Required/elective subjects
* Curriculum status

Avoid hard-coding curriculum structures.

---

## Class Schedules

Allow academic staff to create and manage class schedules.

Include:

* Grade
* Section
* Subject
* Teacher
* Day
* Period
* Room
* Academic year
* Term/semester

---

## Period Management

Allow administrators to configure:

* Period names
* Start time
* End time
* Break periods
* School days
* Number of periods

Do not hard-code a fixed timetable structure.

---

## Room Allocation

Allow classrooms to be assigned to:

* Classes
* Sections
* Subjects
* Periods

Prevent room conflicts.

---

# 3. ATTENDANCE SYSTEM

Implement/extend a complete attendance system.

## Daily Attendance

Teachers/authorized staff should be able to record:

* Present
* Absent
* Late
* Excused
* Other configured attendance statuses

Support:

* Individual attendance
* Class attendance
* Bulk attendance

Record who submitted/changed attendance.

---

## Monthly Attendance

Provide monthly attendance views.

Allow filtering by:

* Student
* Class
* Section
* Grade
* Month
* Academic year

Show attendance summaries.

---

## Attendance Percentage

Automatically calculate:

* Student attendance percentage
* Class attendance percentage
* Monthly attendance percentage
* Term/semester attendance percentage
* Annual attendance percentage

Use configurable rules where appropriate.

---

## Class Attendance Reports

Generate reports showing:

* Total students
* Present
* Absent
* Late
* Excused
* Attendance percentage

Allow filtering and exporting.

---

## Individual Attendance Reports

Each student's profile should show attendance history.

Include:

* Daily history
* Monthly summary
* Term summary
* Annual summary
* Attendance percentage

---

## Automatic Parent Absence Notification

When a student is marked absent, support automatic parent/guardian notification.

Notification channels should integrate with the system's notification architecture:

* In-app
* SMS
* Email
* Push notification where supported

Allow administrators to configure whether absence notifications are enabled.

Avoid sending duplicate notifications for the same attendance event.

---

## QR/RFID Attendance

Prepare the attendance system for QR/RFID-based attendance.

### QR

Allow authorized staff to scan a student's QR code and record attendance.

### RFID

If RFID hardware is available, design the system so RFID readers can be integrated without rewriting the attendance module.

The attendance system should still work normally without hardware.

---

# 4. EXAMINATION & RESULTS

Extend the existing examination/results system.

## Report Cards

Allow authorized users to generate official student report cards.

---

## Transcript Generation

Generate official transcripts using the student's historical academic records.

Do not lose previous academic-year results when the student moves to a new year.

---

## Result Publishing

Implement result publishing.

Results should have clear states such as:

* Draft
* Submitted
* Under Review
* Approved
* Published

Students/parents should only see results once they are officially published.

---

## Result Approval Workflow

Implement this workflow:

**Teacher enters marks
→ Academic Coordinator reviews
→ Director/authorized user approves
→ Results are published**

The exact permissions must respect the existing authentication/role system.

Do not allow unauthorized users to approve or publish results.

Maintain an audit trail for:

* Mark entry
* Mark changes
* Review
* Approval
* Publishing

---

# 5. REPORT CARDS & TRANSCRIPTS

Automatically generate:

* Student report card
* Semester report
* Annual report
* Transcript
* Grade summary
* Subject performance
* Attendance summary
* Class rank
* Teacher comments
* Principal/director comments

Allow authorized users to preview reports before publishing.

Support:

* PDF
* Printing

Use the school's configurable logo, name, address, academic year, grading system, and report-card design.

Do not hard-code report-card templates.

---

# 6. HOMEWORK & ASSIGNMENTS

Implement a complete assignment system.

## Teachers

Teachers should be able to:

* Create assignments
* Upload files
* Set deadlines
* Assign to specific classes
* Assign to specific sections
* Receive student submissions
* Grade assignments
* Leave feedback
* Track late submissions

Assignments should support configurable status such as:

* Draft
* Published
* Closed
* Graded

---

## Students

Students should be able to:

* View assignments
* Download materials
* Submit work
* View grades
* Receive teacher feedback
* See deadlines
* See submission status

Support late-submission tracking.

---

# 7. TIMETABLE SYSTEM

Create a visual timetable system.

Support:

* Class timetable
* Teacher timetable
* Room timetable
* Subject timetable
* Period management
* Conflict detection

### Conflict Detection

Prevent conflicts such as:

**Teacher A → Grade 10A at 9:00**

and

**Teacher A → Grade 11B at 9:00**

at the same time.

Also detect:

* Room conflicts
* Class conflicts
* Teacher conflicts
* Duplicate periods

Show clear conflict messages before saving.

---

# 8. TRANSPORTATION MANAGEMENT

Implement a transportation module that can be enabled/disabled according to the school.

## Bus Management

Store:

* Bus number/name
* Capacity
* Registration information where applicable
* Status
* Assigned route
* Driver
* Other relevant information

---

## Drivers

Manage:

* Driver profiles
* Contact information
* Assigned buses
* License information where appropriate
* Driver status

---

## Bus Routes

Manage:

* Route name
* Stops
* Pickup locations
* Drop-off locations
* Assigned bus
* Assigned driver

---

## Bus Capacity

Track:

* Maximum capacity
* Assigned students
* Available seats

Prevent over-assignment.

---

## Student Assignment

Allow authorized users to assign students to:

* Bus
* Route
* Pickup point
* Drop-off point

---

## Pickup/Drop-off Locations

Maintain student transportation locations.

---

## Transportation Fees

If applicable, support:

* Transportation fee
* Payment status
* Student transportation balance

Integrate with the existing finance system if one exists.

---

## Bus Attendance

Track whether students board/use transportation.

---

## Driver Information

Connect driver information with assigned transportation records.

---

## Future GPS Support

Design the transportation architecture so GPS tracking can be added later without redesigning the entire module.

---

# 9. TEACHER MANAGEMENT

Extend teacher management.

Include:

* Teacher profiles
* Qualifications
* Departments
* Subjects
* Assigned classes
* Timetable
* Attendance
* Leave requests
* Performance records
* Documents
* Payroll integration
* Teacher workload

Do not create a separate disconnected teacher database if teacher records already exist.

Use the existing teacher records throughout the entire system.

---

## Teacher Workload

Calculate/display relevant workload information such as:

* Number of classes
* Number of subjects
* Teaching periods
* Assigned students

---

## Teacher Documents

Allow authorized users to store relevant teacher documents securely.

---

## Payroll Integration

If payroll already exists, integrate teacher records with it.

If payroll does not exist, do not create an unnecessarily large payroll system unless required by the existing architecture. Prepare clean integration points for future payroll functionality.

---

# 10. PARENT PORTAL

Create a dedicated parent/guardian portal.

Parents should be able to see:

* Child profile
* Attendance
* Results
* Grades
* Assignments
* Timetable
* Fees
* Payment history
* Announcements
* Teacher messages
* School events

---

## Multiple Children

A parent may have multiple children.

Provide an easy child switcher:

**Parent → Child 1**

**Parent → Child 2**

**Parent → Child 3**

The parent must only see information belonging to their own linked children.

Never allow a parent to access another student's data.

---

# 11. NOTIFICATION SYSTEM

Create a centralized notification system.

Support notifications for:

* Announcements
* Exam reminders
* Assignment deadlines
* Absence alerts
* Fee reminders
* Payment confirmations
* Result publication
* School events

Channels:

* In-app
* Email
* SMS
* Push notifications where supported

---

## Notification Settings

Notifications must be configurable.

Allow authorized administrators to configure:

* Notification type
* Enabled/disabled
* Recipient
* Channel
* Timing
* Templates

Do not hard-code notification behavior.

Maintain notification history.

Show:

* Sent
* Failed
* Pending
* Read/unread where applicable

---

# 12. EXECUTIVE DASHBOARD

Create a high-level dashboard for the Director/authorized leadership users.

Show live or current system statistics such as:

**Students:** 1,250
**Teachers:** 85
**Attendance Today:** 94%
**Outstanding Fees:** 320,000
**Average Performance:** 78%

Do not hard-code these numbers. They must be calculated from real system data.

---

## Dashboard Charts

Include:

* Student enrollment
* Attendance trends
* Academic performance
* Fee collection
* Teacher statistics
* Class performance

Allow filtering by:

* Academic year
* Term/semester
* Grade
* Section
* Date range

Dashboard widgets should respect user permissions.

---

# 13. ADVANCED REPORTS CENTER

Create a dedicated **Reports Center**.

Reports should include:

* Students
* Attendance
* Exams
* Results
* Teachers
* Classes
* Fees
* Payments
* Library
* Assignments
* Performance
* Transfers
* Graduates

---

## Report Features

Allow:

**Filter → Generate → Preview → Export → Print**

Support:

* PDF
* Excel
* Printing

Where useful, allow saved report filters.

Reports must use real database data.

Do not generate fake/demo statistics.

---

# 14. SECURITY

Strengthen the entire EduProject security architecture.

## Role-Based Access Control

Implement/extend:

* Role-based access control
* Permission management

Permissions should control access to:

* Pages
* Modules
* Actions
* Records
* Sensitive operations

Do not rely only on frontend hiding. Enforce permissions on the backend/API as well.

---

## Secure Authentication

Support:

* Secure login
* Password hashing
* Password reset
* Session management
* Session expiration
* Account protection

---

## Two-Factor Authentication

Prepare/implement 2FA for appropriate accounts, especially administrative accounts.

---

## Login History

Track:

* User
* Date/time
* Login success/failure
* Device information where appropriate
* IP address where appropriate

---

## Audit Logs

Create a centralized audit system.

Examples:

> Registrar changed student information.

> Teacher entered Mathematics marks.

> Academic Coordinator approved results.

> Accountant recorded payment.

Audit important actions throughout the application.

Include:

* User
* Action
* Module
* Record affected
* Timestamp
* Previous value where appropriate
* New value where appropriate

Audit logs should be protected from unauthorized modification.

---

## IP/Device Tracking

Where appropriate, record security-related login/device information.

Respect privacy and avoid collecting unnecessary information.

---

## Data Encryption

Protect sensitive information both:

* During transmission
* At rest where appropriate

Use the security capabilities of the existing infrastructure/framework.

---

## Automatic Backups

Implement/configure automatic database backup functionality.

Support:

* Scheduled backups
* Backup history
* Backup status
* Manual backup where authorized
* Restore strategy/documentation

Never expose backup functionality to unauthorized users.

---

# 15. SCHOOL SETTINGS

Create/extend a centralized school configuration system.

Allow authorized administrators to configure:

* School name
* Logo
* Address
* Phone
* Email
* Academic year
* Grading system
* Attendance rules
* Fee types
* Classes
* Sections
* Subjects
* Departments
* Notification settings
* Report-card templates

---

## School Branding

The school's configured branding should automatically appear where appropriate in:

* Student ID cards
* Report cards
* Transcripts
* PDFs
* Official reports
* Notifications where applicable

---

## Academic Year Configuration

Allow the school to create and manage academic years.

Do not destroy previous academic-year data when starting a new year.

Historical records must remain accessible.

---

## Grading System

Make grading configurable instead of hard-coded.

Support the school's existing grading rules and allow authorized administrators to configure them.

---

## Attendance Rules

Make attendance behavior configurable.

For example:

* What counts as present
* What counts as absent
* Late rules
* Excused absence
* Attendance percentage calculation

---

## Fee Types

Allow administrators to configure fee categories instead of hard-coding them.

---

## Classes, Sections, Subjects & Departments

Manage these centrally so other modules can reuse the same records.

Do not create duplicate class, subject, teacher, or student records in individual modules.

---

## Notification Settings

Connect school-level notification configuration with the central notification system.

---

## Report-Card Templates

Allow authorized administrators to configure report-card templates.

Templates should support the school's:

* Logo
* Name
* Address
* Grading system
* Subjects
* Marks
* Attendance
* Teacher comments
* Principal/director comments
* Signatures
* Academic year
* Term/semester

---

# IMPORTANT DATA & ARCHITECTURE REQUIREMENTS

Before coding, inspect the existing project and identify:

1. Existing frontend framework
2. Existing backend framework
3. Existing database
4. Existing authentication
5. Existing user/role system
6. Existing student model
7. Existing teacher model
8. Existing class/section model
9. Existing subject model
10. Existing academic-year structure
11. Existing attendance system
12. Existing examination/results system
13. Existing file storage
14. Existing notification system
15. Existing reporting/PDF functionality

Then create an implementation plan based on what already exists.

---

# DATABASE REQUIREMENTS

Do not duplicate existing database entities.

Reuse existing models wherever possible.

For new functionality:

* Create appropriate relationships
* Add indexes where needed
* Add foreign keys
* Add validation
* Preserve historical data
* Use migrations
* Do not destroy production data
* Make migrations reversible where practical

Before changing existing database structures, check how existing features depend on them.

---

# UI/UX REQUIREMENTS

Maintain the existing EduProject visual identity.

Every new module should have:

* Responsive layout
* Clear navigation
* Search
* Filtering where appropriate
* Pagination for large datasets
* Loading states
* Empty states
* Error states
* Success feedback
* Confirmation dialogs for destructive actions
* Form validation
* Accessible controls

For large datasets, avoid loading everything at once.

---

# PERMISSION REQUIREMENTS

Every module must respect the existing roles and permissions.

For example:

### Teacher

Can generally:

* Manage their assignments
* Enter marks
* Record attendance
* View their classes
* Manage their assignments

### Academic Coordinator

Can:

* Manage academic assignments
* Review marks
* Manage curriculum
* Review results
* Manage timetables

### Registrar

Can:

* Register students
* Manage student records
* Manage admission
* Manage transfers
* Manage student documents

### Director / Authorized Administrator

Can:

* Approve results
* View executive dashboards
* Access high-level reports
* Configure appropriate school settings

Do not assume these permissions are correct if the existing project already has a permission structure. Integrate with the existing system.

---

# TESTING REQUIREMENTS

After implementation, test each feature.

Test:

* Normal workflows
* Invalid inputs
* Duplicate records
* Permission restrictions
* Unauthorized access
* Empty data
* Large datasets
* Mobile responsiveness
* PDF generation
* File uploads
* Notifications
* Database relationships
* Historical records
* Bulk imports
* Attendance calculations
* Result approval workflow
* Timetable conflicts
* Student promotion
* Student transfer
* Student graduation

Pay special attention to security and data integrity.

---

# IMPLEMENTATION STRATEGY

Do not try to blindly add everything at once.

Work in logical stages:

### Stage 1

Inspect the existing project and produce a feature/architecture gap analysis.

### Stage 2

Implement student management enhancements and student ID/card functionality.

### Stage 3

Implement academic assignments, curriculum, schedules, periods, and rooms.

### Stage 4

Implement attendance and QR/RFID-ready attendance.

### Stage 5

Implement examination approval, report cards, and transcripts.

### Stage 6

Implement homework and assignments.

### Stage 7

Implement timetable and conflict detection.

### Stage 8

Implement transportation.

### Stage 9

Enhance teacher management.

### Stage 10

Implement parent portal.

### Stage 11

Implement centralized notifications.

### Stage 12

Implement executive dashboard.

### Stage 13

Implement Reports Center.

### Stage 14

Strengthen security, audit logs, authentication, backups, and permissions.

### Stage 15

Implement/expand centralized school settings.

After every stage:

**Test → Fix → Verify → Continue.**

---

# FINAL REQUIREMENT

The goal is to make EduProject feel like **one integrated school management platform**, not a collection of unrelated features.

Existing functionality must remain intact.

New functionality must connect to existing:

* Students
* Teachers
* Parents
* Classes
* Sections
* Subjects
* Academic years
* Attendance
* Exams
* Results
* Fees
* Notifications
* Reports
* Authentication
* Permissions

Do not use mock data as a substitute for real functionality.

Do not remove working features.

Do not rebuild the application unnecessarily.

**Inspect first → plan integration → implement → migrate safely → test → fix → verify.**





# something i need

1. directors only see what academics,and registrars only allowed them to see when they get into their(academics and registrars) workspace.
2. let directors configure the school logo under settings.
3. Student can't enroll them selves now. it says this registration belongs to another school. fix it
4. on editing subjects,display all informations filled during subject creation, and allow editing of all fields.
5. the logout button on the directors, academics, and registrars workspace is duplicated. remove the longer with 'logout' text.
6. Improve the analytics page. specially...that one bargraph. Enable expanding it on clicking.
7. still leave request from academics is being sent back to themselve. it not be. it must be sent to director only and has to be saved as request history there. they can't approve themselves. 
 follow this
 student request is sent to hroom of the class and academics
 teachers(subject and hrooms) request is sent to academics of the class and director
 academics request is sent to director.

8. every users must have profile nav to see or edit their name and profile photos. own role editing for worker is not allowed. Every change made is reported to body that thing belongs to.
9. The system work flow should be like this:
Platform owner registers the school and creates the first director account. The director then create  One academics and registrars. Registrars registers Students and parents. Academics Registers Teachers and Subjects. Teachers manage their classes, subjects, and students. Parents can view their children's information. Students can view their own information. All users can request changes or leave requests according to the defined workflow.

10. during student transfering,let the registrar select the destination school from a list of schools registered in the platform. The system should validate that the selected school exists and is active. also let the registrar enter the reason for transfer and any additional notes. The transfer request should be sent to the director of the current school for approval. Once approved, the system should update the student's records and notify both the current and destination schools. all transfer history should be maintained for auditing purposes and all student data must be transfered to the new school without loss of information.
10. learning resource page must be available to only academics,students and teachers only. Students can view and dowload learning resources. also they can uplaod their own learning resources for review by academics and teachers. Academics and teachers can upload, edit, and delete learning resources. All uploaded resources must be categorized by subject and grade level. The system should support file types such as PDF, DOCX, PPTX, and images. A search and filter functionality should be implemented to allow users to easily find resources based on subject, grade level, or keywords.
11. The system should have a notification system that alerts users when new learning resources are uploaded or when their uploaded resources have been reviewed. Notifications should be sent via email and in-app notifications. Users should be able to manage their notification preferences in their profile settings.
12. Let the director craete staff categoies and let the academics assign teachers to those categories. The system should allow the director to define different staff categories such as administrative, teaching(Social science,natural science,language,sports), support, etc. Each category can have specific permissions and access levels. Academics can then assign teachers to these categories based on their roles and responsibilities. The system should ensure that only authorized users can create and manage staff categories, and all changes should be logged for auditing purposes.
13. Let the system notify the family members of students when their child is marked absent or late. The notification should include the date, time, and reason for the absence or lateness. The system should allow parents to acknowledge the notification and provide a reason for their child's absence or lateness if applicable. All notifications and acknowledgments should be logged for auditing purposes.
14. The system should generate report card for students at the end of the year. The report card should include the student's grades for each subject, attendance record, teacher comments,school logo and overall performance. The system should allow teachers to enter grades and comments for their students, and academics to review and approve the report cards before they are published. Parents and students should be able to view and download the report cards from their respective portals. It is better if it is configurable to allow the school to customize the report card template and include additional information such as extracurricular activities, awards, and achievements. The system should also allow for the generation of transcripts for students who are transferring or graduating from the school.
15.the action buttons on exam page are too many...so put 3 dots(...) infront of each exams under action column and so by clicking on those dots all actions apears(as dropdown thing).
16. Let question bank fetch questions from every school data base and let them share. every question prepared on the platorm...including the exam it self must be stored there...but it must be after the exam is ended.

extra thing i need is:prepare one gatway with credentilas which leads to Exam generation page:
let me give you more details:for example: as our school final exam is prepared by Oromia bireau(reginal education rulers). there are more than 10 schools which shares the same exam for final exam. So on that page,let them select which school can take the exam,which grade the exam belongs to,how much the weighs,subjects,etc....you know. Just it differs from the normal exam cration page by School selecting. Multiple selection is allowed. Add search functionality where needed.


# lattest errors:
exam and dashboard pages are not working for students.
self test quiz page has also an error. 'Take it'button doesn't work.



# something i need to be done on directors page:
1. merge 'class list',just 'students' nav is enough with some extar features taken from class list. Merge them in best way and name it as 'students' with behavior,sending warnings.
2. assignments and practice quizzes...remove it from directors,registrars(if exist).
4. move rating config under settings and my ratings to/under profile.
premium activation must require payments with telling what they get by activating it. It must have a payment gateway with all the necessary details.
5. report card printing must be available to directors and academics only. Students and parents can view it but can't print it. But they can request printing from the director or academics. The request must be sent to the director for approval and once approved, the system should allow the student or parent to print the report card. All requests and approvals should be logged for auditing purposes.
6. Profile image must be seen every where in the system where the user is logged in. It must be seen on the top right corner of the page, next to the user's name. Clicking on the profile image should open a dropdown menu with options to view profile, edit profile, change password, and logout. The profile image should also be visible in notifications and messages where applicable.
7.Check about the stream and section of the students. It must be displayed in the student profile and also in the student list. The stream and section should be editable by the registrar and academics, but not by students or parents. All changes to stream and section should be logged for auditing purposes....
8. I need beautiful profile page that looks very proffessional and clean. It must have the following features: Make it look like a proffecional profile page with a clean and modern design. Include the following features:
- Profile picture with the ability to upload and change the picture.
- Personal information section with fields for name, email, phone number, address, and date of birth. Allow users to edit their personal information and save changes.
- Academic information section with fields for grade, section, stream, and academic year. Allow users to view their academic information but not edit it.
- Contact information section with fields for emergency contact name, relationship, and phone number. Allow users to edit their emergency contact information and save changes.
- Change password section with fields for current password, new password, and confirm new password. Allow users to change their password and save changes.
Gui should be responsive and work well on desktop and mobile devices. Use a clean and modern design with appropriate colors, fonts, and spacing. Use icons and visual cues to enhance the user experience. Ensure that the profile page is accessible to all users, including those with disabilities. Use appropriate HTML tags, ARIA attributes, and keyboard navigation to make the page accessible. Test the profile page with screen readers and other assistive technologies to ensure that it is usable by all users.
9. Now each page of the has a little info,just one nav one function. very specific. But i need one page has dozens of features and functions.
10. Let the 'teachers' nav be 'schoolWoekers' and let it include all school workers including teachers,registrars,academics and directors. Under that page there must be a search functionality to search for any school worker by name, role, or department. Each worker's profile should be accessible from the list, and clicking on a worker should open their detailed profile page with all relevant information and actions available based on the user's permissions. and also let the page has categories of school workers such as administrative staff, teaching staff, support staff, and management staff. Each category should have its own section on the page with a list of workers in that category. The page should also allow authorized users to add new school workers, edit existing worker profiles, and remove workers from the system. All actions should be logged for auditing purposes.


Honestly the ai tools is cool stuff. But there are some things needs improvements. fo eg.the ai have generated the plan for teacher,but the 




# next move
1.The exam progress graph on the student dashboard is not what i needed. Just it has to be real line graph that is based on the real data from student examresult. Also change the design. fix it
2. the analytics page is not fetching real time result. For example on report card my result of physics is 100,but on that page it is not. fix it.
3. prepare schedule page for teachers based Daily class schedule. You know the subjects and teachers are linked. so based on that thing take class schedule of students and use the data to prepare schedule for students. 
4. there is something i have cought during test. There is setting button for hroom or teachers on the clickable profile menu where logout is also avilable. you know teachers are not permitted to access it. even in readonly access.
5. Hroom enters their only students list,marks,etc. They can't see,edit other classes mark. even the same grade level with d/t section. If it is already done,let it stay.
6. Let the action options at everywhere,whre there is more than 1 action is available got 3 dots and let those action stay under it. when clicked let them float over everything. Look closely. not increase z-index blindely.
7. apply thesame design that applied to students profile for every users type's profile.
