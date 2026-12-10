from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle, Flowable

OUT = Path(__file__).with_name("SheFix.ai_Pitch_Draft.pdf")
NAVY=colors.HexColor("#111820"); BLUE=colors.HexColor("#1687B5"); CYAN=colors.HexColor("#55C8E8")
INK=colors.HexColor("#18232D"); MUTED=colors.HexColor("#607080"); PALE=colors.HexColor("#EAF5F9")
styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name="CoverTitle",parent=styles["Title"],fontName="Helvetica-Bold",fontSize=30,leading=35,textColor=colors.white,alignment=TA_LEFT))
styles.add(ParagraphStyle(name="CoverSub",parent=styles["BodyText"],fontSize=12,leading=18,textColor=colors.HexColor("#D9EAF2")))
styles.add(ParagraphStyle(name="H1x",parent=styles["Heading1"],fontSize=21,leading=25,textColor=NAVY,spaceAfter=9))
styles.add(ParagraphStyle(name="H2x",parent=styles["Heading2"],fontSize=11,leading=14,textColor=BLUE,spaceBefore=7,spaceAfter=4))
styles.add(ParagraphStyle(name="Bodyx",parent=styles["BodyText"],fontSize=9,leading=13,textColor=INK,spaceAfter=5))
styles.add(ParagraphStyle(name="Smallx",parent=styles["BodyText"],fontSize=7.5,leading=10,textColor=MUTED))
styles.add(ParagraphStyle(name="Cellx",parent=styles["BodyText"],fontSize=7.8,leading=10.5,textColor=INK))

def link(label,url): return f'<link href="{url}" color="#1687B5"><u>{label}</u></link>'

class Architecture(Flowable):
    def __init__(self): super().__init__(); self.width=170*mm; self.height=88*mm
    def draw(self):
        c=self.canv
        s=self.width/170
        def box(x,y,w,h,title,sub,fill=PALE):
            x,y,w,h=x*s,y*s,w*s,h*s
            c.setFillColor(fill); c.setStrokeColor(BLUE); c.roundRect(x,y,w,h,5,fill=1,stroke=1)
            c.setFillColor(NAVY); c.setFont("Helvetica-Bold",8); c.drawCentredString(x+w/2,y+h-13*s,title)
            c.setFillColor(MUTED); c.setFont("Helvetica",6.6)
            for i,line in enumerate(sub.split("\n")): c.drawCentredString(x+w/2,y+h-24*s-i*9*s,line)
        def arrow(x1,y1,x2,y2,label=""):
            x1,y1,x2,y2=x1*s,y1*s,x2*s,y2*s
            c.setStrokeColor(BLUE); c.setFillColor(BLUE); c.line(x1,y1,x2,y2); c.line(x2,y2,x2-4*s,y2+3*s); c.line(x2,y2,x2-4*s,y2-3*s)
            if label: c.setFont("Helvetica",6); c.setFillColor(MUTED); c.drawCentredString((x1+x2)/2,(y1+y2)/2+4*s,label)
        box(4,54,50,30,"VS Code Extension","Shell events + Copilot draft\nExplicit mic/camera buttons",colors.HexColor("#E8F6FB"))
        box(62,54,44,30,"React Web UI","Simple fix guide\nVisible agent trace",colors.HexColor("#E8F6FB"))
        box(114,54,54,30,"FastAPI","Pydantic REST API\nRedaction + validation")
        arrow(54,69,62,69); arrow(106,69,114,69,"/api/chat")
        box(65,7,45,30,"LangGraph Supervisor","Routes and reviews\nthread checkpoint",colors.HexColor("#D8F1FA"))
        box(4,7,50,30,"Diagnosis Agent","Groq analysis\nSafe beginner guidance")
        box(120,7,48,30,"Docs Agent + Tool","Allowlisted official\nCLI documentation")
        arrow(137,54,108,37,"workflow"); arrow(65,22,54,22); arrow(110,22,120,22)
        c.setFont("Helvetica-Oblique",6.2); c.setFillColor(MUTED)
        c.drawCentredString(85*s,1*s,"Vercel hosts the production web/API. Postgres is supported when DATABASE_URL is configured.")

class ProductCard(Flowable):
    def __init__(self): super().__init__(); self.width=170*mm; self.height=86*mm
    def draw(self):
        c=self.canv; w=self.width; h=self.height
        c.setFillColor(colors.HexColor("#10151A")); c.roundRect(0,0,w,h,8,fill=1,stroke=0)
        c.setFillColor(colors.HexColor("#232B33")); c.roundRect(8,h-17,w-16,10,4,fill=1,stroke=0)
        c.setFillColor(CYAN); c.setFont("Helvetica-Bold",7); c.drawString(13,h-12,"SHEFIX.AI  |  by SHAK  |  terminal help without the drama")
        c.setFillColor(colors.HexColor("#202830")); c.roundRect(10,9,w-20,h-34,6,fill=1,stroke=0)
        c.setFillColor(CYAN); c.setFont("Helvetica-Bold",7); c.drawString(17,h-42,"AGENT FLOW  |  supervisor > diagnosis-agent > supervisor-review")
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold",11); c.drawString(17,h-60,"npm could not find the requested script")
        c.setFillColor(colors.HexColor("#CDD7DE")); c.setFont("Helvetica",7.3)
        c.drawString(17,h-74,"Check the available script names first, then use the exact one in package.json.")
        y=h-96
        for n,title,detail in [("1","List this project's scripts","npm run"),("2","Check package.json in VS Code","Explorer > package.json > scripts"),("3","Retry with a listed name","Use the exact script name shown")]:
            c.setFillColor(BLUE); c.circle(21,y+2,5,fill=1,stroke=0); c.setFillColor(colors.white); c.setFont("Helvetica-Bold",6); c.drawCentredString(21,y,n)
            c.setFillColor(colors.white); c.setFont("Helvetica-Bold",7.5); c.drawString(32,y+2,title)
            c.setFillColor(colors.HexColor("#AFC1CE")); c.setFont("Helvetica",6.6); c.drawString(32,y-8,detail); y-=18

def footer(canvas,doc):
    canvas.saveState(); canvas.setStrokeColor(colors.HexColor("#D6E2E8")); canvas.line(20*mm,14*mm,A4[0]-20*mm,14*mm)
    canvas.setFont("Helvetica",7); canvas.setFillColor(MUTED); canvas.drawString(20*mm,9*mm,"SheFix.ai by SHAK | Pitch draft | 10 Dec 2026")
    canvas.drawRightString(A4[0]-20*mm,9*mm,str(doc.page)); canvas.restoreState()

doc=SimpleDocTemplate(str(OUT),pagesize=A4,rightMargin=20*mm,leftMargin=20*mm,topMargin=18*mm,bottomMargin=20*mm,title="SheFix.ai pitch and architecture")
story=[]
cover=Table([[Paragraph("SheFix.ai<br/><font size='15'>by SHAK</font>",styles["CoverTitle"]),Paragraph("AI help for terminal errors, built for people who are new to the command line.",styles["CoverSub"])]],colWidths=[78*mm,82*mm],rowHeights=[86*mm])
cover.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),NAVY),("VALIGN",(0,0),(-1,-1),"MIDDLE"),("LEFTPADDING",(0,0),(-1,-1),12*mm),("RIGHTPADDING",(0,0),(-1,-1),9*mm)]))
story += [Spacer(1,7*mm),cover,Spacer(1,8*mm),Paragraph("The product",styles["H1x"]),Paragraph("SheFix.ai detects failed commands in the VS Code integrated terminal, explains the cause in plain language, and turns the next action into a short checklist. A LangGraph supervisor coordinates diagnosis and official-documentation specialists. In the extension, SHAK's Tavus Pal can join when the account has conversation allowance; microphone and camera start off and the user opts in.",styles["Bodyx"]),Paragraph("Live links",styles["H2x"]),Paragraph(link("Public GitHub repository","https://github.com/SHAK-ai/SheFix.ai")+"<br/>"+link("Live SheFix.ai app","https://shefix-ai.vercel.app")+"<br/>"+link("Author LinkedIn","https://www.linkedin.com/in/shak-ai/")+" | "+link("Author GitHub","https://github.com/SHAK-ai"),styles["Bodyx"]),Paragraph("Verified production status",styles["H2x"]),Paragraph("The Vercel production UI and FastAPI /api/chat endpoint are live. A real production request returned a three-step guide and this trace: supervisor > diagnosis-agent > supervisor-review. Tavus HTTP 402 preserves the fix guide and reports the Pal as unavailable; provider quota cannot be bypassed.",styles["Bodyx"]),PageBreak()]
story += [Paragraph("System architecture",styles["H1x"]),Paragraph("The React UI submits a Pydantic-validated request to FastAPI. LangGraph routes the conversation, calls a diagnosis or allowlisted documentation specialist, and returns a reviewed response with an agent trace. The extension can use Copilot as an optional draft before server-side Groq supervision.",styles["Bodyx"]),Spacer(1,5*mm),Architecture(),Spacer(1,4*mm),Paragraph("Agent responsibilities and safety",styles["H2x"])]
roles=[("Supervisor","Routes specialist work, retains thread state, reviews steps, and removes risky generated commands."),("Diagnosis agent","Interprets sanitized terminal context through the configured Groq model."),("Documentation agent","Uses an allowlisted tool to return recognized CLI vendors' official docs."),("Persistence","SQLite locally; Postgres when DATABASE_URL is set. Vercel currently uses temporary instance-local SQLite. Durable production Postgres remains to be configured."),("Tavus Pal","Backend validates configuration, creates/cleans conversations, and keeps the API secret server-side. Exhausted allowance leaves the fix guide usable.")]
t=Table([[Paragraph(f"<b>{a}</b>",styles["Cellx"]),Paragraph(b,styles["Cellx"])] for a,b in roles],colWidths=[36*mm,128*mm])
t.setStyle(TableStyle([("BACKGROUND",(0,0),(0,-1),PALE),("GRID",(0,0),(-1,-1),0.4,colors.HexColor("#C5D7E0")),("VALIGN",(0,0),(-1,-1),"TOP"),("LEFTPADDING",(0,0),(-1,-1),7),("RIGHTPADDING",(0,0),(-1,-1),7),("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6)]))
story += [t,PageBreak()]
story += [Paragraph("Validated beginner flow",styles["H1x"]),Paragraph("A safe npm missing-script example was submitted to the live app. The response showed the real agent trace and Windows-friendly steps: list scripts with `npm run`, inspect package.json in VS Code, then retry only with a listed name.",styles["Bodyx"]),ProductCard(),Spacer(1,2*mm),Paragraph("Illustrative recreation of the validated live result. This is not a raw browser screenshot; add an unaltered screenshot before final submission.",styles["Smallx"]),Paragraph("Required documents",styles["H2x"]),Paragraph("Technical Requirements, Product Requirements, UI/UX Brief, Backend Schema, High-Level Design, and Low-Level Design are included in the public repository.",styles["Bodyx"]),Paragraph("Submission checklist",styles["H2x"])]
check=[("Public GitHub + live URL","Ready - links on page 1"),("System architecture","Included on page 2"),("Genuine working-UI screenshot","Pending - add an unaltered capture of live agent routing"),("2-3 minute Loom/Drive walkthrough","Pending - record and add the share link"),("Durable production checkpointer","Pending - provision Postgres and configure DATABASE_URL; Vercel SQLite is temporary")]
ct=Table([[Paragraph(f"<b>{a}</b>",styles["Cellx"]),Paragraph(b,styles["Cellx"])] for a,b in check],colWidths=[55*mm,109*mm])
ct.setStyle(TableStyle([("BACKGROUND",(0,0),(0,-1),PALE),("GRID",(0,0),(-1,-1),0.4,colors.HexColor("#C5D7E0")),("VALIGN",(0,0),(-1,-1),"TOP"),("LEFTPADDING",(0,0),(-1,-1),7),("RIGHTPADDING",(0,0),(-1,-1),7),("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6)]))
story += [ct,Spacer(1,4*mm),Paragraph("Walkthrough outline",styles["H2x"]),Paragraph("Show the SheFix.ai side panel, run a harmless failing command, then explain the summary and three short steps. Point out the Supervisor, Diagnosis Agent, Documentation Agent, and trace. Show mic/camera opt-in controls and the Let me fix it stop control. Explain that live Tavus video depends on the account's allowance while the guide remains available.",styles["Bodyx"])]
doc.build(story,onFirstPage=footer,onLaterPages=footer)
print(OUT)
