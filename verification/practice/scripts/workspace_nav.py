"""Activate a workspace once through the navigation visible at this width."""
def navigate(page, name, key=False):
    dest = f'a[href="#{name}"], a[href^="#{name}/"]'
    links = page.locator("header nav, #marketNav").locator(dest).filter(visible=True)
    if not links.count():
        trigger = page.locator("#moreTools summary")
        trigger.press("Enter") if key else trigger.click()
        links = page.locator("#toolsMenu").locator(dest).filter(visible=True)
    links.press("Enter") if key else links.click()
